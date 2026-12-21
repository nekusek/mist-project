package api

import (
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mist-project/mist/internal/config"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/ws"
)

func TestOperatorTickets(t *testing.T) {
	var tickets operatorTickets
	now := time.Now()
	grant := operatorTicket{mac: "mac", hostID: 1, peer: "ip", action: "deploy", binding: "old"}
	for _, field := range []string{"peer", "host", "mac", "action", "password", "expiry"} {
		key := tickets.issue(grant, now)
		attempt, when := grant, now
		switch field {
		case "peer":
			attempt.peer = "elsewhere"
		case "host":
			attempt.hostID++
		case "mac":
			attempt.mac = "other"
		case "action":
			attempt.action = "capture"
		case "password":
			attempt.binding = "new"
		case "expiry":
			when = now.Add(90 * time.Second)
		}
		if tickets.consume(key, attempt, when) {
			t.Fatal(field)
		}
	}
	key := tickets.issue(grant, now)
	if !tickets.consume(key, grant, now) || tickets.consume(key, grant, now) {
		t.Fatal("expected exactly one use")
	}
}

func TestPrivatePXEInventory(t *testing.T) {
	store, err := db.Open(filepath.Join(t.TempDir(), "mist.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	cfg := config.Default()
	s := NewServer(cfg, store, nil, nil, ws.NewHub(), nil, "test")
	router := s.Router()
	const mac = "02:17:aa:04:05:06"
	const password = "OnlyForLab&123"
	if err := store.SetSetting("pxe_show_capture", "true"); err != nil {
		t.Fatal(err)
	}
	const unlock = "unlock?mac=" + mac + "&action=capture"
	const capture = "quick-capture?mac=" + mac + "&image_id=1"
	_, err = store.CreateHost(&models.Host{Name: "PC", PrimaryMAC: mac, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.CreateImage(&models.Image{Name: "Staff image", IsEnabled: true})
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, data string, code int) string {
		t.Helper()
		req := httptest.NewRequest(method, "http://mist.test/api/v1/ipxe/"+path, strings.NewReader(data))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != code {
			t.Fatalf("%s got %d instead of %d", path, w.Code, code)
		}
		return w.Body.String()
	}
	body := "password=" + url.QueryEscape(password)
	call("POST", unlock, body, 401)
	hash, err := HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	if err = store.SetSetting("pxe_deploy_pin", hash); err != nil {
		t.Fatal(err)
	}
	boot := call("GET", "boot?mac="+mac, "", 200)
	if !strings.Contains(boot, "item --secret mist_password") || strings.Contains(boot, "Staff image") || strings.Contains(boot, hash) || strings.Contains(boot, "quick-capture?") {
		t.Fatal("public menu")
	}
	call("POST", unlock, "password=wrong", 401)
	call("POST", unlock+"&"+body, "", 401)
	call("POST", capture, "pin="+url.QueryEscape(password), 401)
	call("POST", capture, "ticket=invalid", 401)
	private := call("POST", unlock, body, 200)
	match := regexp.MustCompile("param ticket ([a-zA-Z0-9]+)").FindStringSubmatch(private)
	if len(match) < 2 || !strings.Contains(private, "Staff image") || strings.Contains(private, password) {
		t.Fatal("private submenu")
	}
	ticket := "ticket=" + match[1]
	call("POST", capture, ticket, 200)
	call("POST", capture, ticket, 401)
	tasks, err := store.ListTasks(10)
	if err != nil || len(tasks) != 1 || tasks[0].Type != "capture" {
		t.Fatal("expected exactly one capture")
	}
}
