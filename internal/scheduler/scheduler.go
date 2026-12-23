package scheduler

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/multicast"
	"github.com/mist-project/mist/internal/wol"
	"github.com/mist-project/mist/internal/ws"
)

type Runner struct {
	store *db.Store
	mcast *multicast.Manager
	hub   *ws.Hub
}

func New(store *db.Store, mcast *multicast.Manager, hub *ws.Hub) *Runner {
	return &Runner{store: store, mcast: mcast, hub: hub}
}

func (r *Runner) Start(ctx context.Context) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			_ = r.store.FailAbandoned(false)
			r.tick(now)
		}
	}
}

func (r *Runner) tick(now time.Time) {
	items, err := r.store.ListScheduledTasks()
	if err != nil {
		return
	}

	for _, st := range items {
		if !st.Enabled {
			continue
		}
		if !isDue(st, now) {
			continue
		}
		r.execute(st)
		disable := st.ScheduleType == "once"
		_ = r.store.MarkScheduledTaskRun(st.ID, disable)
	}
}

func (r *Runner) execute(st models.ScheduledTask) {
	r.store.AddAuditLog("scheduler", "schedule_execute", st.Name, st.Action, "localhost")

	if st.TargetType == "room" || st.TargetType == "all" {
		var roomID *int64
		imageID := st.ImageID
		broadcast := "255.255.255.255"
		// Earlier schedules must never expand to every workstation.
		if st.TargetType == "room" {
			room, err := r.store.GetRoom(st.TargetID)
			if err != nil {
				return
			}
			roomID = &room.ID
			if room.BroadcastIP != "" {
				broadcast = room.BroadcastIP
			}
			if imageID == nil {
				imageID = room.DefaultImageID
			}
		} else if st.TargetID != 0 {
			return
		}
		hosts, err := r.store.ListHosts(roomID)
		if err != nil {
			return
		}
		enabled := make([]models.Host, 0, len(hosts))
		ids := make([]int64, 0, len(hosts))
		for _, h := range hosts {
			if h.Enabled {
				enabled = append(enabled, h)
				ids = append(ids, h.ID)
			}
		}
		if len(ids) == 0 || st.Action != "wol" && imageID == nil {
			return
		}
		if st.Action == "multicast_deploy" {
			_, err = r.mcast.StartSession(multicast.StartRequest{
				Name: st.Name, RoomID: roomID, HostIDs: ids, ImageID: *imageID, MinReceivers: len(ids), Wake: st.WakeHosts,
			})
			if err != nil {
				r.store.AddAuditLog("scheduler", "schedule_failed", st.Name, err.Error(), "localhost")
			}
			return
		}
		for _, h := range enabled {
			if st.Action == "wol" {
				_ = wol.Send(h.PrimaryMAC, r.store.WakeAddress(broadcast))
			} else if st.Action == "deploy" {
				if t, e := r.store.CreateTask("deploy", h.ID, h.RoomID, *imageID, nil); e == nil {
					r.hub.Broadcast("task_update", t)
					if st.WakeHosts {
						_ = wol.Send(h.PrimaryMAC, r.store.WakeAddress(broadcast))
					}
				}
			}
		}
		return
	}
	if st.TargetType != "host" {
		return
	}

	host, err := r.store.GetHost(st.TargetID)
	if err != nil || !host.Enabled {
		return
	}
	bcast := "255.255.255.255"
	if host.RoomID != nil {
		if rm, err := r.store.GetRoom(*host.RoomID); err == nil && rm.BroadcastIP != "" {
			bcast = rm.BroadcastIP
		}
	}
	switch st.Action {
	case "wol":
		_ = wol.Send(host.PrimaryMAC, r.store.WakeAddress(bcast))
	case "deploy":
		if st.ImageID == nil {
			return
		}
		if t, err := r.store.CreateTask("deploy", host.ID, host.RoomID, *st.ImageID, nil); err == nil {
			r.hub.Broadcast("task_update", t)
			if st.WakeHosts {
				_ = wol.Send(host.PrimaryMAC, r.store.WakeAddress(bcast))
			}
		}
	}
}

func isDue(st models.ScheduledTask, now time.Time) bool {
	if st.ScheduleType == "once" {
		return st.RunAt != nil && !now.Before(*st.RunAt)
	}
	if st.LastRunAt != nil && now.Sub(*st.LastRunAt) < 55*time.Second {
		return false
	}

	fields := strings.Fields(st.CronExpr)
	if len(fields) == 5 {
		return matchCronField(fields[0], now.Minute()) &&
			matchCronField(fields[1], now.Hour()) &&
			matchCronField(fields[2], now.Day()) &&
			matchCronField(fields[3], int(now.Month())) &&
			matchCronField(fields[4], int(now.Weekday()))
	}
	return false
}

func matchCronField(expr string, val int) bool {
	if expr == "*" {
		return true
	}
	for _, part := range strings.Split(expr, ",") {
		if n, err := strconv.Atoi(strings.TrimSpace(part)); err == nil && n == val {
			return true
		}
	}
	return false
}
