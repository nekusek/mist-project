package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/ws"
)

func testOperations(t *testing.T) (*Server, func(string, string, int, any)) {
	t.Helper()
	store, err := db.Open(filepath.Join(t.TempDir(), "mist.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	st, err := storage.New(t.TempDir(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{store: store, storage: st, hub: ws.NewHub()}
	r := chi.NewRouter()
	r.Post("/hosts", s.handleCreateHost)
	r.Post("/images", s.handleCreateImage)
	r.Post("/hosts/{id}/deploy", s.handleHostTask("deploy"))
	r.Post("/schedules", s.handleCreateSchedule)
	r.Post("/schedules/{id}/toggle", s.handleToggleSchedule)
	return s, func(path, data string, want int, out any) {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, path, strings.NewReader(data)))
		if w.Code != want {
			t.Errorf("%s got %d want %d", path, w.Code, want)
			return
		}
		if out != nil {
			if err := json.Unmarshal(w.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func TestExplicitDisabledOnCreate(t *testing.T) {
	_, post := testOperations(t)
	var h models.Host
	var img models.Image
	post("/hosts", `{"name":"PC","primary_mac":"52:54:00:11:44:55","enabled":false,"hostname_changer":false}`, 201, &h)
	if h.Enabled || h.HostnameChanger {
		t.Error("explicitly disabled workstation or hostname changer enabled")
	}
	post("/images", `{"name":"inactive","is_enabled":false}`, 201, &img)
	if img.IsEnabled {
		t.Error("explicitly disabled image enabled")
	}
	post("/hosts", `{"name":"PC2","primary_mac":"52:54:00:11:44:56"}`, 201, &h)
	post("/images", `{"name":"active"}`, 201, &img)
	if !h.Enabled || !h.HostnameChanger || !img.IsEnabled {
		t.Error("omitted flags must retain defaults")
	}
}

func TestCannotInterruptImagingByEditing(t *testing.T) {
	s, post := testOperations(t)
	var h models.Host
	var img models.Image
	post("/hosts", `{"name":"PC","primary_mac":"52:54:00:11:44:55"}`, 201, &h)
	post("/images", `{"name":"image"}`, 201, &img)
	task, err := s.store.CreateTask("capture", h.ID, nil, img.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	h.Enabled = false
	if _, err = s.store.UpdateHost(h.ID, &h); err == nil {
		t.Error("disabled pending host")
	}
	img.IsEnabled = false
	if _, err = s.store.UpdateImage(img.ID, &img); err == nil {
		t.Fatal("disabled pending image")
	}
	img.IsEnabled = true
	if _, err = s.store.Claim(task.ID, h.ID); err != nil {
		t.Fatal(err)
	}
	img.IsProtected = true
	if _, err = s.store.UpdateImage(img.ID, &img); err == nil {
		t.Fatal("blocked active capture by toggling protection")
	}
	if err = s.store.UpdateTaskProgress(task.ID, "completed", 100, 0, 1, 1, 0, "", "", ""); err == nil {
		t.Fatal("completed capture without publishing image")
	}
	if err = s.store.UpdateImageManifest(img.ID, &models.ImageManifest{Generation: task.ID, DiskLayout: "gpt"}, 1, 1); err != nil {
		t.Fatal(err)
	}
	if err = s.store.UpdateTaskProgress(task.ID, "completed", 100, 0, 1, 1, 0, "", "", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = s.store.UpdateImage(img.ID, &img); err != nil {
		t.Fatal(err)
	}
	if _, err = s.store.UpdateHost(h.ID, &h); err != nil {
		t.Fatal(err)
	}
}

func TestScheduleAndImageValidation(t *testing.T) {
	s, post := testOperations(t)
	post("/hosts", `{"name":"PC","primary_mac":"52:54:00:11:44:55"}`, 201, nil)
	post("/images", `{"name":"empty"}`, 201, nil)
	post("/hosts/1/deploy", `{"image_id":1}`, 409, nil)
	const base = `{"name":"lab","target_type":"host","target_id":1,`
	for _, body := range []string{
		`"action":"wol","schedule_type":"once"}`,
		`"action":"wol","schedule_type":"once","run_at":"2000-01-01T00:00:00Z"}`,
		`"action":"wol","schedule_type":"recurring","cron_expr":"61 * * * *"}`,
		`"action":"deploy","schedule_type":"recurring","cron_expr":"0 20 * * 1"}`,
		`"action":"deploy","image_id":1,"schedule_type":"recurring","cron_expr":"0 20 * * 1"}`,
	} {
		post("/schedules", base+body, 400, nil)
	}
	var st models.ScheduledTask
	post("/schedules", base+fmt.Sprintf(`"action":"wol","schedule_type":"once","run_at":%q}`, time.Now().UTC().Add(time.Hour).Format(time.RFC3339)), 201, &st)
	if err := s.store.MarkScheduledTaskRun(st.ID, true); err != nil {
		t.Fatal(err)
	}
	post(fmt.Sprintf("/schedules/%d/toggle", st.ID), `{"enabled":true}`, 409, nil)
}

func TestScheduledImageDeletion(t *testing.T) {
	s, post := testOperations(t)
	post("/hosts", `{"name":"PC","primary_mac":"52:54:00:11:44:55"}`, 201, nil)
	var img models.Image
	post("/images", `{"name":"system"}`, 201, &img)
	task, err := s.store.CreateTask("capture", 1, nil, img.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.store.Claim(task.ID, 1); err != nil {
		t.Fatal(err)
	}
	if err = s.store.UpdateImageManifest(img.ID, &models.ImageManifest{Generation: task.ID, DiskLayout: "gpt"}, 1, 1); err != nil {
		t.Fatal(err)
	}
	if err = s.store.UpdateTaskProgress(task.ID, "completed", 100, 0, 1, 1, 0, "", "", ""); err != nil {
		t.Fatal(err)
	}
	var st models.ScheduledTask
	post("/schedules", `{"name":"unicast","action":"deploy","target_type":"host","target_id":1,"image_id":1,"schedule_type":"recurring","cron_expr":"0 17 * * 2"}`, 201, &st)
	if err = s.store.DeleteImage(img.ID); err != db.ErrScheduledImage {
		t.Fatalf("scheduled image deletion: %v", err)
	}
	if err = s.store.ToggleScheduledTask(st.ID, false); err != nil {
		t.Fatal(err)
	}
	if err = s.store.DeleteImage(img.ID); err != db.ErrScheduledImage {
		t.Fatalf("paused schedule lost its image: %v", err)
	}
	if err = s.store.DeleteScheduledTask(st.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.store.DeleteImage(img.ID); err != nil {
		t.Fatal(err)
	}
}

func TestPartialImageEdit(t *testing.T) {
	s, post := testOperations(t)
	post("/images", `{"name":"system","is_protected":true,"zstd_level":6}`, 201, nil)
	r := chi.NewRouter()
	r.Put("/images/{id}", s.handleUpdateImage)
	for _, tc := range []struct {
		body   string
		status int
	}{
		{`{"description":"new"}`, http.StatusOK},
		{`{"name":"  "}`, http.StatusBadRequest},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/images/1", strings.NewReader(tc.body)))
		if w.Code != tc.status {
			t.Fatalf("edit %s: %d", tc.body, w.Code)
		}
	}
	img, err := s.store.GetImage(1)
	if err != nil || img.Name != "system" || !img.IsProtected || !img.IsEnabled || img.ZstdLevel != 6 || img.Description != "new" {
		t.Fatal(img, err)
	}
}
