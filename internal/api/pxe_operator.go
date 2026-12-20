package api

import (
	"crypto/rand"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/ipxe"
)

// A successful password check authorizes one operation on this workstation.
// Tickets are neither boot claims nor panel sessions and never go into URLs.
type operatorTicket struct {
	mac, peer, action, binding string
	hostID                     int64
	expires                    time.Time
}
type operatorTickets struct {
	mu      sync.Mutex
	entries map[string]operatorTicket
}

func (t *operatorTickets) issue(entry operatorTicket, now time.Time) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.entries == nil {
		t.entries = make(map[string]operatorTicket)
	}
	for key, v := range t.entries {
		if !now.Before(v.expires) || v.mac == entry.mac {
			delete(t.entries, key)
		}
	}
	if len(t.entries) >= 4096 {
		return ""
	}
	key := rand.Text()
	entry.expires = now.Add(90 * time.Second)
	t.entries[key] = entry
	return key
}

func (t *operatorTickets) consume(key string, want operatorTicket, now time.Time) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	entry, ok := t.entries[key]
	if !ok {
		return false
	}
	delete(t.entries, key)
	want.expires = entry.expires
	return entry == want && now.Before(entry.expires)
}

func (s *Server) handleOperatorUnlock(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	action := r.URL.Query().Get("action")
	mac := db.NormalizeMAC(r.URL.Query().Get("mac"))
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	p := s.store.GetPXESettings()
	if err != nil || mac == "" || !ipxe.OperatorEnabled(p, action) || r.ParseForm() != nil ||
		len(r.PostForm.Get("password")) > 72 || !VerifyPassword(p.DeployPIN, r.PostForm.Get("password")) {
		http.Error(w, "access denied", 401)
		return
	}
	host, err := s.store.FindHostByMAC(mac)
	if err != nil || !host.Enabled {
		http.Error(w, "registered and enabled host required", 403)
		return
	}
	ctx := ipxe.BootContext{ServerURL: s.publicURLForRequest(r), Host: host, PXE: p}
	if action == "multicast" {
		ctx.ActiveMcasts, err = s.store.ListActiveMulticastSessions()
	} else {
		ctx.Images, err = s.store.ListImages()
	}
	if err != nil {
		http.Error(w, "inventory unavailable", 500)
		return
	}
	key := s.operator.issue(operatorTicket{mac: mac, peer: peer, action: action, binding: sessionBinding(p.DeployPIN), hostID: host.ID}, time.Now())
	if key == "" {
		http.Error(w, "busy", 503)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write([]byte(ipxe.RenderOperatorMenu(ctx, action, key)))
}

func (s *Server) allowQuick(w http.ResponseWriter, r *http.Request, action string) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	p := s.store.GetPXESettings()
	mac := db.NormalizeMAC(r.URL.Query().Get("mac"))
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil || mac == "" || !ipxe.OperatorEnabled(p, action) || r.ParseForm() != nil || r.PostForm.Get("ticket") == "" {
		return false
	}
	host, err := s.store.FindHostByMAC(mac)
	return err == nil && host.Enabled && s.operator.consume(r.PostForm.Get("ticket"), operatorTicket{mac: mac, peer: peer, action: action, binding: sessionBinding(p.DeployPIN), hostID: host.ID}, time.Now())
}
