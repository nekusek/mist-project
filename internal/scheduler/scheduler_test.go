package scheduler

import (
	"path/filepath"
	"testing"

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
	for i, h := range []models.Host{
		{Name: "old", PrimaryMAC: "02:00:00:00:00:01", RoomID: &room.ID, Enabled: true},
		{Name: "new", PrimaryMAC: "02:00:00:00:00:02", Enabled: true},
		{Name: "disabled", PrimaryMAC: "02:00:00:00:00:03", Enabled: false},
	} {
		saved, err := store.CreateHost(&h)
		if err != nil {
			t.Fatal(err)
		}
		if i == 2 {
			saved.Enabled = false
			if _, err := store.UpdateHost(saved.ID, saved); err != nil {
				t.Fatal(err)
			}
		}
	}
	r := New(store, nil, ws.NewHub())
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
