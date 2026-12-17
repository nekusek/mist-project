package api

import (
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/mist-project/mist/internal/config"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/multicast"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/updater"
	"github.com/mist-project/mist/internal/ws"
	"github.com/mist-project/mist/web"
)

type Server struct {
	cfg     *config.Config
	store   *db.Store
	storage *storage.Manager
	mcast   *multicast.Manager
	hub     *ws.Hub
	updater *updater.Service
	version string
}

func NewServer(cfg *config.Config, store *db.Store, st *storage.Manager, mcast *multicast.Manager, hub *ws.Hub, upd *updater.Service, version string) *Server {
	return &Server{
		cfg:     cfg,
		store:   store,
		storage: st,
		mcast:   mcast,
		hub:     hub,
		updater: upd,
		version: version,
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RealIP)
	r.Use(middleware.Recoverer)

	r.Get("/boot/{file}", s.handleServeBootFile)

	r.Route("/api/v1", func(api chi.Router) {
		api.Get("/health", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": s.version})
		})

		api.Get("/auth/me", s.handleAuthMe)
		api.Post("/auth/setup", s.handleAuthSetup)
		api.Post("/auth/login", s.handleAuthLogin)
		api.Post("/auth/logout", s.handleAuthLogout)

		api.Get("/ipxe/boot", s.handleIPXEBoot)
		api.Get("/ipxe/quick-deploy", s.handleIPXEQuickDeploy)

		api.Post("/agent/register", s.handleAgentRegister)
		api.Post("/agent/tasks/{id}/progress", s.handleAgentTaskProgress)

		api.Get("/stream/manifest/{slug}", s.handleStreamManifestGet)
		api.Post("/stream/capture/{slug}/manifest", s.handleStreamManifestPut)
		api.Put("/stream/capture/{slug}/{filename}", s.handleStreamCaptureFile)
		api.Get("/stream/deploy/{slug}/{filename}", s.handleStreamDeployFile)

		api.Group(func(priv chi.Router) {
			priv.Use(s.requireAdmin)

			priv.Get("/ws", s.hub.HandleWS)
			priv.Get("/dashboard", s.handleDashboard)
			priv.Get("/network/interfaces", s.handleListInterfaces)
			priv.Get("/settings", s.handleGetSettings)
			priv.Put("/settings", s.handleUpdateSettings)
			priv.Get("/updates/check", s.handleCheckUpdates)
			priv.Post("/updates/apply", s.handleApplyUpdate)

			priv.Get("/rooms", s.handleListRooms)
			priv.Post("/rooms", s.handleCreateRoom)
			priv.Put("/rooms/{id}", s.handleUpdateRoom)
			priv.Delete("/rooms/{id}", s.handleDeleteRoom)
			priv.Post("/rooms/{id}/wol", s.handleRoomWOL)
			priv.Post("/rooms/{id}/multicast", s.handleRoomMulticast)

			priv.Get("/hosts", s.handleListHosts)
			priv.Post("/hosts", s.handleCreateHost)
			priv.Put("/hosts/{id}", s.handleUpdateHost)
			priv.Delete("/hosts/{id}", s.handleDeleteHost)
			priv.Post("/hosts/{id}/wol", s.handleHostWOL)
			priv.Post("/hosts/{id}/deploy", s.handleHostTask("deploy"))
			priv.Post("/hosts/{id}/capture", s.handleHostTask("capture"))

			priv.Get("/images", s.handleListImages)
			priv.Post("/images", s.handleCreateImage)
			priv.Put("/images/{id}", s.handleUpdateImage)
			priv.Delete("/images/{id}", s.handleDeleteImage)

			priv.Get("/tasks", s.handleListTasks)
			priv.Post("/tasks/{id}/cancel", s.handleCancelTask)

			priv.Get("/multicast", s.handleListMulticast)
			priv.Post("/multicast", s.handleStartMulticast)
			priv.Post("/multicast/{id}/cancel", s.handleCancelMulticast)
		})
	})

	r.Handle("/*", s.spaHandler())
	return r
}

func (s *Server) spaHandler() http.Handler {
	dist, err := web.DistFS()
	if err != nil {
		return http.NotFoundHandler()
	}
	fileServer := http.FileServer(http.FS(dist))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if clean == "" {
			clean = "index.html"
		}
		if _, err := fs.Stat(dist, clean); err != nil {
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			fileServer.ServeHTTP(w, r2)
			return
		}
		fileServer.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	return json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(dst)
}

func parseIDParam(r *http.Request, key string) (int64, error) {
	return strconv.ParseInt(chi.URLParam(r, key), 10, 64)
}
