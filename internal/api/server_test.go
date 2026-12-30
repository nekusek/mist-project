package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mist-project/mist/internal/config"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/models"
	"github.com/mist-project/mist/internal/multicast"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/updater"
	"github.com/mist-project/mist/internal/ws"
)

func TestBootAndTaskPermissions(t *testing.T) {
	dir := t.TempDir()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("MIST_DATA_DIR", dir)
	cfg, err := config.Load(filepath.Join(dir, "config.json"))
	must(err)
	store, err := db.Open(cfg.DBPath)
	must(err)
	defer store.Close()
	st, err := storage.New(cfg.ImagesDir, cfg.TFTPDir)
	must(err)
	hub := ws.NewHub()
	mc := multicast.NewManager(store, st, hub, 9000)
	defer mc.Shutdown()
	s := NewServer(cfg, store, st, mc, hub, updater.New("", "dev"), "dev")
	router := s.Router()
	var cookie *http.Cookie
	diskSelection := false
	call := func(method, path, data, token string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "http://mist.test/api/v1/"+path, strings.NewReader(data))
		if cookie != nil {
			req.AddCookie(cookie)
		}
		req.Header.Set("Content-Type", "application/json")
		if diskSelection {
			req.Header.Set("X-Mist-Disk-Selection", "1")
		}
		req.Header.Set("X-Mist-Task-Token", token)
		req.Header.Set("X-Mist-Agent-Token", token)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s got %d want %d", method, path, w.Code, want)
		}
		return w
	}
	call("GET", "tasks", "", "", 401)
	user := fmt.Sprintf(`{"username":"teacher","password":%q}`, cfg.JWTSecret[:22])
	cookie = call("POST", "auth/setup", user, "", 201).Result().Cookies()[0]
	adminCookie := cookie
	originalURL := cfg.PublicURL
	call("PUT", "settings", `{"public_url":"http://192.0.2.4","image_zstd":"9","mcast_ttl":"999"}`, "", 400)
	if cfg.PublicURL != originalURL || store.GetSetting("image_zstd", "") == "9" {
		t.Fatal("partial settings update")
	}
	call("PUT", "settings", `{"pxe_deploy_pin":"unexpected"}`, "", 400)
	call("PUT", "settings", `{"dual_boot":"ubuntu","image_zstd":"1","image_os":"linux","image_layout":"mbr","session_hours":"2","wol_broadcast":"192.0.2.255","mcast_addr":"239.1.2.3","host_prefix":"lab-"}`, "", 200)
	if !strings.Contains(call("GET", "pxe/preview", "", "", 200).Body.String(), "choose --default ubuntu --timeout") {
		t.Fatal("PXE preview ignored dual boot default")
	}
	if store.WakeAddress("") != "192.0.2.255" || store.WakeAddress("192.0.3.255") != "192.0.3.255" || store.GetMulticastDefaults("").Address != "239.1.2.3" {
		t.Fatal("network defaults ignored")
	}
	imgDefaults, err := store.CreateImage(&models.Image{IsEnabled: true, Name: "Defaults"})
	must(err)
	if imgDefaults.ZstdLevel != 1 || imgDefaults.OSType != "linux" || imgDefaults.DiskLayout != "mbr" {
		t.Fatal("image defaults ignored")
	}
	must(store.DeleteImage(imgDefaults.ID))
	report := call("GET", "network/boot", "", "", 200).Body.String()
	if !strings.Contains(report, "snponly-usb.efi") || strings.Contains(report, cfg.JWTSecret) || strings.Contains(report, cfg.AgentToken) {
		t.Fatal("boot file report invalid")
	}
	call("POST", "auth/setup", user, "", 409)
	must(cfg.Save(false))
	extra := filepath.Join(cfg.DataDir, "storage", "extra")
	must(os.MkdirAll(extra, 0750))
	attachment := fmt.Sprintf(`{"name":"extra","path":%q}`, extra)
	call("POST", "storage", `{"name":"extra","path":"/etc"}`, "", 400)
	call("POST", "storage", attachment, "", 201)
	call("POST", "storage", attachment, "", 409)
	reloaded, err := config.Load(cfg.ConfigFile)
	must(err)
	if reloaded.StoragePaths["extra"] != extra || reloaded.JWTSecret != cfg.JWTSecret {
		t.Fatal("storage not persisted or secrets changed")
	}
	_, err = st.Volume("extra")
	must(err)
	call("GET", "tasks", "", "", 200)
	bad := httptest.NewRequest("POST", "http://mist.test/api/v1/hosts", nil)
	bad.AddCookie(cookie)
	bad.Header.Set("Origin", "http://other.test")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, bad)
	if w.Code != 403 {
		t.Fatal("cross-origin write allowed")
	}
	passwordHash, err := HashPassword(cfg.JWTSecret)
	must(err)
	_, err = store.CreateUser("reader", passwordHash, "viewer")
	must(err)
	cookie = call("POST", "auth/login", fmt.Sprintf(`{"username":"reader","password":%q}`, cfg.JWTSecret), "", 200).Result().Cookies()[0]
	call("GET", "tasks", "", "", 200)
	call("POST", "hosts", "{}", "", 403)
	call("POST", "storage", attachment, "", 403)
	call("POST", "host-groups", "{}", "", 403)
	call("POST", "tasks/1/cancel", "", "", 403)
	call("POST", "tasks/clear-completed", "", "", 403)
	call("DELETE", "host-groups/1", "", "", 403)
	call("GET", "users", "", "", 403)
	call("GET", "network/boot", "", "", 403)
	call("PUT", "settings", `{"registration_mode":"disabled"}`, "", 403)
	if cookie.MaxAge != 7200 {
		t.Fatal("session lifetime ignored")
	}
	cookie = nil
	const mac = "52:54:00:11:44:55"
	boot := call("GET", "ipxe/boot?mac="+mac, "", "", 200).Body.String()
	if strings.Contains(boot, cfg.AgentToken) {
		t.Fatal("server secret in public script")
	}
	match := regexp.MustCompile(`mist_agent_token=([^[:space:]]+)`).FindStringSubmatch(boot)
	if len(match) < 2 {
		t.Fatal("registration ticket missing")
	}
	register := `{"primary_mac":"52:54:00:11:44:55","nics":[{"mac_address":"52:54:00:11:44:56"}]}`
	call("POST", "agent/register", register, cfg.AgentToken, 401)
	// A ticket obtained before a policy change must not bypass the new restriction.
	must(store.SetSetting("registration_mode", "known"))
	call("POST", "agent/register", register, match[1], 403)
	must(store.SetSetting("registration_mode", "all"))
	registration := call("POST", "agent/register", register, match[1], 200)
	if !strings.Contains(registration.Body.String(), "lab-114455") {
		t.Fatal("host prefix ignored")
	}
	must(store.SetSetting("registration_mode", "known"))
	call("POST", "agent/register", register, match[1], 200)
	must(store.SetSetting("registration_mode", "disabled"))
	call("POST", "agent/register", register, match[1], 403)
	must(store.SetSetting("registration_mode", "all"))
	call("POST", "agent/register", `{"primary_mac":"52:54:00:11:44:57"}`, match[1], 403)
	hosts, err := store.ListHosts(nil)
	must(err)
	if len(hosts) != 1 {
		t.Fatal("duplicate workstation")
	}
	location := t.TempDir()
	must(st.ConfigureVolumes(map[string]string{"lab": location}))
	marker := filepath.Join(location, ".mist-volume")
	if _, e := st.Volume("lab"); e == nil {
		t.Fatal("unmarked storage accepted")
	}
	must(os.WriteFile(marker, []byte("lab\n"), 0600))
	img, err := store.CreateImage(&models.Image{IsEnabled: true, Name: "disk", Volume: "lab"})
	must(err)
	must(store.UpdateHostInventory(hosts[0].ID, "", "", "", "", "", "", "", 0, "", 0, nil, "", []models.Disk{{Name: "nvme0n1", Serial: "drive1", Size: 512}}))
	host, err := store.GetHost(hosts[0].ID)
	must(err)
	host.CaptureDiskID = host.Disks[0].ID
	_, err = store.UpdateHost(host.ID, host)
	must(err)
	task, err := store.CreateTask("capture", hosts[0].ID, nil, img.ID, nil)
	must(err)
	path := fmt.Sprintf("agent/tasks/%d/", task.ID)
	claim := s.grant("claim", mac, task.ID)
	call("POST", path+"claim", "", match[1], 401)
	call("POST", path+"claim", "", claim, 409)
	diskSelection = true
	var v struct {
		Token  string
		DiskID string `json:"disk_id"`
	}
	must(json.Unmarshal(call("POST", path+"claim", "", claim, 200).Body.Bytes(), &v))
	if v.DiskID == "" || v.DiskID != host.CaptureDiskID {
		t.Fatal("claim omitted the selected source")
	}
	call("POST", path+"claim", "", claim, 409)
	call("GET", "stream/manifest/disk", "", v.Token, 401)
	call("PUT", "stream/capture/wrong/p1.partclone.zst", "test", v.Token, 401)
	call("PUT", "stream/capture/disk/config.json", "test", v.Token, 400)
	call("PUT", "stream/capture/disk/p1.partclone.zst", "test", v.Token, 200)
	call("PUT", "stream/capture/disk/partition_table.sfdisk", "table", v.Token, 200)
	manifest := `{"schema_version":1,"disk_layout":"gpt","disk_size_bytes":2048,"source_disk":"/dev/vda","sector_size":512,"compression":"zstd","partitions":[{"number":1,"filesystem":"ext4","size_bytes":512,"compressed_bytes":4,"file_name":"p1.partclone.zst"}]}`
	call("POST", "stream/capture/disk/manifest", manifest, v.Token, 200)
	img, err = store.GetImage(img.ID)
	must(err)
	_, err = st.VerifiedManifest(t.Context(), img, true)
	must(err)
	if img.Volume != "lab" {
		t.Fatal("lost volume binding")
	}
	vol, err := st.Volume(img.Volume)
	must(err)
	file, err := vol.ImageFilePath(storage.Generation(img), "p1.partclone.zst")
	must(err)
	must(os.WriteFile(marker, []byte("another"), 0600))
	if _, e := st.VerifiedManifest(t.Context(), img, true); e == nil {
		t.Fatal("changed volume accepted")
	}
	must(os.WriteFile(marker, []byte("lab"), 0600))
	must(os.WriteFile(file, []byte("fail"), 0600))
	if _, err = st.VerifiedManifest(t.Context(), img, true); err == nil {
		t.Fatal("changed file passed SHA256 verification")
	}
	cookie = adminCookie
	cancel := fmt.Sprintf("tasks/%d/cancel", task.ID)
	call("POST", cancel, "", "", 200)
	call("POST", cancel, "", "", 409)
	cookie = nil
	call("POST", path+"heartbeat", "", v.Token, 403)
	call("POST", path+"progress", `{"status":"completed"}`, v.Token, 401)
}

func TestAuthenticationBudgetAndCSV(t *testing.T) {
	a := attemptLimit{}
	now := time.Now()
	for range 12 {
		if !a.allow("first", now) {
			t.Fatal("early throttle")
		}
	}
	if a.allow("first", now) || !a.allow("second", now) || !a.allow("first", now.Add(time.Minute)) {
		t.Fatal("invalid budget or reset")
	}
	if csvField("  =1+1") != "'  =1+1" || csvField("normal") != "normal" {
		t.Fatal("unsafe CSV")
	}
}

func TestFirstLogin(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("MIST_DATA_DIR", dir)
	cfg, err := config.Load(filepath.Join(dir, "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	hash, err := HashPassword("password")
	if err != nil {
		t.Fatal(err)
	}
	code, err := HashPassword("TESTCODE")
	if err != nil {
		t.Fatal(err)
	}
	if err = store.InitInstallerAdmin(hash, code); err != nil {
		t.Fatal(err)
	}
	if store.InitInstallerAdmin(hash, code) == nil {
		t.Fatal("installer reset an existing account")
	}
	user, err := store.GetUserByUsername("mist")
	if err != nil {
		t.Fatal(err)
	}
	srv := NewServer(cfg, store, nil, nil, ws.NewHub(), nil, "test")
	router := srv.Router()
	call := func(path, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("POST", "http://mist.test/api/v1/auth/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s: got %d want %d", path, w.Code, want)
		}
		return w
	}
	const login = `{"username":"mist","password":"password"}`
	pending := call("login", login, 200)
	if len(pending.Result().Cookies()) != 0 || !strings.Contains(pending.Body.String(), `"change_required":true`) {
		t.Fatal("temporary password must not grant a session")
	}
	call("setup", login, 409)
	const change = `{"username":"mist","password":"password","code":"TESTCODE","new_password":"changed-for-test"}`
	call("first-password", strings.Replace(change, "TESTCODE", "bad", 1), 401)
	call("first-password", strings.Replace(change, "changed-for-test", "password", 1), 400)
	cookie := call("first-password", change, 200).Result().Cookies()
	if len(cookie) != 1 {
		t.Fatal("missing session after change")
	}
	if _, err = srv.validSession(cookie[0].Value); err != nil {
		t.Fatal(err)
	}
	if store.FinishFirstLogin(user, hash) == nil {
		t.Fatal("duplicate change succeeded")
	}
	call("first-password", change, 401)
	call("login", login, 401)
	call("login", strings.Replace(login, `:"password"`, `:"changed-for-test"`, 1), 200)
}
