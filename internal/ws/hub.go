package ws

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/mist-project/mist/internal/models"
)

type Event struct {
	Type    string `json:"type"`
	Payload any    `json:"payload"`
}

type client struct {
	send chan []byte
}

type Hub struct {
	mu      sync.RWMutex
	clients map[*client]struct{}

	bwMu      sync.Mutex
	bwHistory []models.BandwidthPoint
}

func NewHub() *Hub {
	return &Hub{
		clients: make(map[*client]struct{}),
	}
}

func (h *Hub) RecordBandwidth(bps int64) {
	now := time.Now().Unix()
	h.bwMu.Lock()
	defer h.bwMu.Unlock()

	if n := len(h.bwHistory); n > 0 && h.bwHistory[n-1].Timestamp == now {
		if bps > h.bwHistory[n-1].BytesSec {
			h.bwHistory[n-1].BytesSec = bps
		}
		return
	}
	h.bwHistory = append(h.bwHistory, models.BandwidthPoint{Timestamp: now, BytesSec: bps})
	if len(h.bwHistory) > 60 {
		h.bwHistory = h.bwHistory[len(h.bwHistory)-60:]
	}
}

func (h *Hub) BandwidthHistory() []models.BandwidthPoint {
	h.bwMu.Lock()
	defer h.bwMu.Unlock()
	out := make([]models.BandwidthPoint, len(h.bwHistory))
	copy(out, h.bwHistory)
	return out
}

func (h *Hub) Broadcast(eventType string, payload any) {
	data, err := json.Marshal(Event{Type: eventType, Payload: payload})
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients {
		select {
		case c.send <- data:
		default:
		}
	}
}

func (h *Hub) HandleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true,
	})
	if err != nil {
		return
	}
	defer conn.CloseNow()

	c := &client{send: make(chan []byte, 64)}
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()

	defer func() {
		h.mu.Lock()
		delete(h.clients, c)
		h.mu.Unlock()
		close(c.send)
	}()

	ctx := conn.CloseRead(r.Context())
	pingTicker := time.NewTicker(25 * time.Second)
	defer pingTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-c.send:
			if !ok {
				return
			}
			writeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			err := conn.Write(writeCtx, websocket.MessageText, msg)
			cancel()
			if err != nil {
				return
			}
		case <-pingTicker.C:
			pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			err := conn.Ping(pingCtx)
			cancel()
			if err != nil {
				return
			}
		}
	}
}
