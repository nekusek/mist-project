package scheduler

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/ws"
)

func TestServerScope(t *testing.T) {
	store, err := db.Open(filepath.Join(t.TempDir(), "mist.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	room, err := store.CreateRoom(&models.Room{Name: "Legacy"})
	if err != nil {
		t.Fatal(err)
	}
	img, err := store.CreateImage(&models.Image{Name: "System", IsEnabled: true})
	if err != nil {
		t.Fatal(err)
	}
	var source int64
	for i, h := range []models.Host{
		{Name: "old", PrimaryMAC: "02:00:00:00:00:01", RoomID: &room.ID, Enabled: true},
		{Name: "new", PrimaryMAC: "02:00:00:00:00:02", Enabled: true},
		{Name: "disabled", PrimaryMAC: "02:00:00:00:00:03", Enabled: false},
	} {
		saved, err := store.CreateHost(&h)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			source = saved.ID
		}
	}
	r := New(store, nil, ws.NewHub())
	r.execute(models.ScheduledTask{Action: "deploy", TargetType: "all", ImageID: &img.ID})
	if tasks, err := store.ListTasks(10); err != nil || len(tasks) != 0 {
		t.Fatal("scheduled empty image", tasks, err)
	}
	task, err := store.CreateTask("capture", source, nil, img.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Claim(task.ID, source); err != nil {
		t.Fatal(err)
	}
	if err = store.UpdateImageManifest(img.ID, &models.ImageManifest{Generation: task.ID, DiskLayout: "gpt"}, 1, 1); err != nil {
		t.Fatal(err)
	}
	if err = store.UpdateTaskProgress(task.ID, "completed", 100, 0, 1, 1, 0, "", "", ""); err != nil {
		t.Fatal(err)
	}
	if err = store.ClearCompletedTasks(); err != nil {
		t.Fatal(err)
	}
	r.execute(models.ScheduledTask{Action: "deploy", TargetType: "room", TargetID: room.ID, ImageID: &img.ID})
	tasks, err := store.ListTasks(10)
	if err != nil || len(tasks) != 1 || tasks[0].HostName != "old" {
		t.Fatal(tasks, err)
	}
	r.execute(models.ScheduledTask{Action: "deploy", TargetType: "all", ImageID: &img.ID})
	tasks, err = store.ListTasks(10)
	if err != nil || len(tasks) != 2 {
		t.Fatal(tasks, err)
	}
	names := map[string]bool{}
	for _, task := range tasks {
		names[task.HostName] = true
	}
	if !names["old"] || !names["new"] {
		t.Fatal(names)
	}
}

func TestScheduleTiming(t *testing.T) {
	for _, expr := range []string{"0 22 * * 5", "0,59 0,23 1,31 1,12 0,6", "* * * * *"} {
		if !ValidCron(expr) {
			t.Errorf("rejected %q", expr)
		}
	}
	for _, expr := range []string{"", "* * * *", "* * * * * *", "0,,2 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "* * * * 7", "*/5 * * * *", "-1 * * * *", "0 * * * 2,abc"} {
		if ValidCron(expr) {
			t.Errorf("accepted %q", expr)
		}
	}
	last := time.Date(2026, 1, 1, 10, 5, 50, 0, time.UTC)
	st := models.ScheduledTask{ScheduleType: "recurring", CronExpr: "* * * * *", LastRunAt: &last}
	if isDue(st, last.Add(time.Second)) || !isDue(st, last.Add(15*time.Second)) {
		t.Error("expected one run per matching minute")
	}
	st.ScheduleType = "once"
	st.RunAt = &last
	if isDue(st, last.Add(time.Hour)) {
		t.Error("repeated completed one-shot")
	}
}
