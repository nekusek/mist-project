package api

import (
	"encoding/json"
	"github.com/mist-project/mist/internal/sysinit"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"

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
	attempts attemptLimit
	operator operatorTickets
	Metrics  sysinit.Sampler
	cfg      *config.Config
	cfgMu    sync.RWMutex
	store    *db.Store
	storage  *storage.Manager
	mcast    *multicast.Manager
	hub      *ws.Hub
	updater  *updater.Service
	version  string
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
	r.Use(http.NewCrossOriginProtection().Handler)
	r.Use(middleware.Recoverer)
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("X-Frame-Options", "DENY")
			w.Header().Set("Referrer-Policy", "no-referrer")
			if strings.HasPrefix(r.URL.Path, "/api/") {
				w.Header().Set("Cache-Control", "no-store")
			}
			next.ServeHTTP(w, r)
		})
	})

	r.Get("/boot/{file}", s.handleServeBootFile)

	r.Route("/api/v1", func(api chi.Router) {
		api.Get("/health", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": s.version})
		})

		api.Get("/auth/me", s.handleAuthMe)
		api.With(s.attempts.limit).Post("/auth/setup", s.handleAuthSetup)
		api.With(s.attempts.limit).Post("/auth/login", s.handleAuthLogin)
		api.With(s.attempts.limit).Post("/auth/first-password", s.handleFirstPassword)
		api.Post("/auth/logout", s.handleAuthLogout)

		api.Get("/ipxe/boot", s.handleIPXEBoot)
		api.Get("/ipxe/bg.png", s.handleIPXEBGGet)
		api.With(s.attempts.limit).Post("/ipxe/unlock", s.handleOperatorUnlock)
		api.With(s.attempts.limit).Post("/ipxe/quick-deploy", s.handleIPXEQuickDeploy)
		api.With(s.attempts.limit).Post("/ipxe/quick-capture", s.handleIPXEQuickCapture)
		api.With(s.attempts.limit).Post("/ipxe/join-multicast", s.handleIPXEJoinMulticast)

		api.Get("/agent/rooms", s.handleAgentRooms)

		api.Post("/agent/register", s.handleAgentRegister)
		api.Post("/agent/tasks/{id}/claim", s.handleClaim)
		api.Post("/agent/tasks/{id}/heartbeat", s.handleHeartbeat)
		api.Post("/agent/tasks/{id}/progress", s.handleAgentTaskProgress)

		api.Get("/stream/manifest/{slug}", s.handleStreamManifestGet)
		api.Post("/stream/capture/{slug}/manifest", s.handleStreamManifestPut)
		api.Put("/stream/capture/{slug}/{filename}", s.handleStreamCaptureFile)
		api.Get("/stream/deploy/{slug}/{filename}", s.handleStreamDeployFile)

		api.Group(func(priv chi.Router) {
			priv.Use(s.requireAdmin)

			priv.Get("/ws", s.hub.HandleWS)
			priv.Post("/storage", s.handleAttachVolume)
			priv.Get("/storage", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, s.storage.Usage()) })
			priv.Get("/dashboard", s.handleDashboard)
			priv.Get("/bandwidth", s.handleBandwidth)
			priv.Get("/network/interfaces", s.handleListInterfaces)
			priv.Get("/network/boot", s.handleBootStatus)
			priv.Get("/settings", s.handleGetSettings)
			priv.Put("/settings", s.handleUpdateSettings)
			priv.Get("/updates/check", s.handleCheckUpdates)
			priv.Get("/updates/progress", func(w http.ResponseWriter, r *http.Request) {
				writeJSON(w, 200, map[string]string{"stage": s.updater.Progress()})
			})
			priv.Post("/updates/apply", s.handleApplyUpdate)

			priv.Get("/pxe/settings", s.handleGetPXESettings)
			priv.Put("/pxe/settings", s.handleUpdatePXESettings)
			priv.Get("/pxe/preview", s.handlePXEPreview)
			priv.Post("/ipxe/bg.png", s.handleIPXEBGUpload)
			priv.Delete("/ipxe/bg.png", s.handleIPXEBGDelete)

			priv.Get("/rooms", s.handleListRooms)
			priv.Post("/rooms", s.handleCreateRoom)
			priv.Put("/rooms/{id}", s.handleUpdateRoom)
			priv.Delete("/rooms/{id}", s.handleDeleteRoom)
			priv.Post("/rooms/{id}/wol", s.handleRoomWOL)
			priv.Post("/rooms/{id}/multicast", s.handleRoomMulticast)
			priv.Post("/rooms/{id}/deploy-all", s.handleRoomDeployAll)
			priv.Post("/rooms/{id}/assign-image", s.handleRoomAssignImage)
			priv.Post("/rooms/{id}/clear-tasks", s.handleRoomClearTasks)

			priv.Get("/host-groups", s.handleGroups)
			priv.Post("/host-groups", s.handleGroups)
			priv.Put("/host-groups/{id}", s.handleGroups)
			priv.Delete("/host-groups/{id}", s.handleGroups)

			priv.Get("/hosts", s.handleListHosts)
			priv.Post("/hosts", s.handleCreateHost)
			priv.Post("/hosts/batch", s.handleBatchHosts)
			priv.Get("/hosts/export", s.handleExportHostsCSV)
			priv.Post("/hosts/import", s.handleImportHostsCSV)
			priv.Put("/hosts/{id}", s.handleUpdateHost)
			priv.Delete("/hosts/{id}", s.handleDeleteHost)
			priv.Get("/hosts/{id}/snapins", s.handleGetHostSnapins)
			priv.Put("/hosts/{id}/snapins", s.handleSetHostSnapins)
			priv.Post("/hosts/{id}/wol", s.handleHostWOL)
			priv.Post("/hosts/{id}/deploy", s.handleHostTask("deploy"))
			priv.Post("/hosts/{id}/capture", s.handleHostTask("capture"))

			priv.Post("/images/{id}/verify", s.handleVerifyImage)
			priv.Get("/images", s.handleListImages)
			priv.Post("/images", s.handleCreateImage)
			priv.Put("/images/{id}", s.handleUpdateImage)
			priv.Delete("/images/{id}", s.handleDeleteImage)

			priv.Get("/tasks", s.handleListTasks)
			priv.Post("/tasks/clear-completed", s.handleClearCompletedTasks)
			priv.Post("/tasks/{id}/cancel", s.handleCancelTask)

			priv.Get("/multicast/diagnostics", func(w http.ResponseWriter, r *http.Request) {
				writeJSON(w, 200, sysinit.Diagnostics(s.publicURLForRequest(r)))
			})
			priv.Get("/multicast/{id}/clients", func(w http.ResponseWriter, r *http.Request) {
				id, _ := parseIDParam(r, "id")
				v, err := s.store.Receivers(id)
				if err != nil {
					writeError(w, 500, "Cannot read clients")
					return
				}
				writeJSON(w, 200, v)
			})
			priv.Get("/multicast", s.handleListMulticast)
			priv.Post("/multicast", s.handleStartMulticast)
			priv.Post("/multicast/{id}/cancel", s.handleCancelMulticast)

			priv.Get("/snapins", s.handleListSnapins)
			priv.Post("/snapins", s.handleCreateSnapin)
			priv.Put("/snapins/{id}", s.handleUpdateSnapin)
			priv.Delete("/snapins/{id}", s.handleDeleteSnapin)

			priv.Get("/schedules", s.handleListSchedules)
			priv.Post("/schedules", s.handleCreateSchedule)
			priv.Post("/schedules/{id}/toggle", s.handleToggleSchedule)
			priv.Delete("/schedules/{id}", s.handleDeleteSchedule)

			priv.Get("/audit-logs", s.handleListAuditLogs)

			priv.Get("/users", s.handleListUsers)
			priv.Post("/users", s.handleCreateUser)
			priv.Post("/users/{id}/password", s.handleChangeUserPassword)
			priv.Delete("/users/{id}", s.handleDeleteUser)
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
