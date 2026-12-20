package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/mist-project/mist/internal/api"
	"github.com/mist-project/mist/internal/config"
	"github.com/mist-project/mist/internal/db"
	"github.com/mist-project/mist/internal/multicast"
	"github.com/mist-project/mist/internal/scheduler"
	"github.com/mist-project/mist/internal/storage"
	"github.com/mist-project/mist/internal/updater"
	"github.com/mist-project/mist/internal/ws"
)

var Version = "dev"

func main() {
	configPath := flag.String("config", "/etc/mist/config.json", "Path to config file")
	flag.Parse()

	sub := "serve"
	if flag.NArg() > 0 {
		sub = flag.Arg(0)
	}

	switch sub {
	case "check-lab-update":
		if flag.NArg() > 2 {
			log.Fatal("usage: check-lab-update [backup.db]")
		}
		cfg, err := config.Load(*configPath)
		if err != nil {
			log.Fatal(err)
		}
		if err = cfg.Validate(); err != nil {
			log.Fatal(err)
		}
		if err = db.CheckLabUpdate(cfg.DBPath, flag.Arg(1)); err != nil {
			log.Fatal(err)
		}
	case "preflight":
		if flag.NArg() != 2 {
			log.Fatal("Provide a disposable database copy")
		}
		cfg, err := config.Load(*configPath)
		if err != nil {
			log.Fatal(err)
		}
		if err = cfg.Validate(); err != nil {
			log.Fatal(err)
		}
		store, err := db.Open(flag.Arg(1))
		if err != nil {
			log.Fatal(err)
		}
		if err = store.Close(); err != nil {
			log.Fatal(err)
		}
	case "network":
		cfg, err := config.Load(*configPath)
		if err != nil {
			log.Fatal(err)
		}
		if err = cfg.Validate(); err != nil {
			log.Fatal(err)
		}
		conf, err := cfg.DNSMasq()
		if err != nil {
			log.Fatal(err)
		}
		fmt.Print(conf)
	case "version":
		fmt.Println(Version)
	case "update":
		runCLIUpdate(*configPath)
	case "supports-first-login":
		fmt.Println("first-login")
	case "init-admin":
		runInitAdmin(*configPath)
	case "reset-password":
		runResetPassword(*configPath, flag.Args()[1:])
	case "serve":
		runServer(*configPath)
	default:
		log.Fatalf("unknown command %q (supported: serve, update, reset-password, version)", sub)
	}
}

func runServer(configPath string) {
	cfg, err := config.Load(configPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}
	if err := cfg.Validate(); err != nil {
		log.Fatal(err)
	}
	if err := cfg.Save(false); err != nil {
		log.Fatal(err)
	}
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer store.Close()

	st, err := storage.New(cfg.ImagesDir, cfg.TFTPDir)
	if err != nil {
		log.Fatalf("init storage: %v", err)
	}

	if err := st.ConfigureVolumes(cfg.StoragePaths); err != nil {
		log.Fatal(err)
	}
	if err := cfg.WriteChain(); err != nil {
		log.Fatal(err)
	}
	if pin := store.GetPXESettings().DeployPIN; pin != "" && !strings.HasPrefix(pin, "$2") {
		hashed, err := api.HashPassword(pin)
		if err != nil {
			log.Fatal(err)
		}
		if err = store.SetSetting("pxe_deploy_pin", hashed); err != nil {
			log.Fatal(err)
		}
	}
	if err := store.FailAbandoned(true); err != nil {
		log.Fatal(err)
	}
	if err = store.FinishUpdate(Version); err != nil {
		log.Fatal(err)
	}
	hub := ws.NewHub()
	mcast := multicast.NewManager(store, st, hub, cfg.McastBasePort)
	mcast.DefaultInterface = cfg.McastIface
	defer mcast.Shutdown()
	upd := updater.New(cfg.GitHubRepo, Version)
	srv := api.NewServer(cfg, store, st, mcast, hub, upd, Version)

	schedCtx, schedCancel := context.WithCancel(context.Background())
	defer schedCancel()
	go srv.Metrics.Run(schedCtx, hub, cfg.McastIface)
	go scheduler.New(store, mcast, hub).Start(schedCtx)

	httpServer := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 15 * time.Second,
	}

	go func() {
		log.Printf("Mist Project %s listening on %s", Version, cfg.ListenAddr)
		var err error
		if cfg.TLSCert != "" {
			err = httpServer.ListenAndServeTLS(cfg.TLSCert, cfg.TLSKey)
		} else {
			err = httpServer.ListenAndServe()
		}
		if err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}

func runCLIUpdate(configPath string) {
	cfg, err := config.Load(configPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}
	upd := updater.New(cfg.GitHubRepo, Version)
	info, err := upd.Check()
	if err != nil {
		log.Fatalf("update check failed: %v", err)
	}
	if !info.UpdateAvailable {
		fmt.Printf("Already up to date (%s, latest %s)\n", info.CurrentVersion, info.LatestVersion)
		return
	}
	fmt.Printf("Updating %s -> %s...\n", info.CurrentVersion, info.LatestVersion)
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatal(err)
	}
	defer store.Close()
	res, err := upd.Apply(cfg, store)
	if err != nil {
		log.Fatalf("update failed: %v", err)
	}
	fmt.Printf("Installed %s, restart requested. Verify /api/v1/health\n", res.LatestVersion)
}

func runInitAdmin(configPath string) {
	cfg, err := config.Load(configPath)
	if err != nil {
		log.Fatal(err)
	}
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatal(err)
	}
	defer store.Close()
	code := rand.Text()[:12]
	passwordHash, err := api.HashPassword("password")
	if err != nil {
		log.Fatal(err)
	}
	codeHash, err := api.HashPassword(code)
	if err != nil {
		log.Fatal(err)
	}
	if err = store.InitInstallerAdmin(passwordHash, codeHash); err != nil {
		log.Fatal(err)
	}
	// The installer sends this only to the controlling terminal.
	fmt.Println(code)
}

func runResetPassword(configPath string, args []string) {
	if len(args) < 2 {
		log.Fatal("usage: mist reset-password <username> <new-password>")
	}
	cfg, err := config.Load(configPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}
	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer store.Close()

	if args[1] == "-" {
		password, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil {
			log.Fatal("Cannot read password")
		}
		args[1] = strings.TrimRight(password, "\r\n")
	}
	if len(args[1]) < 8 {
		log.Fatal("Password must have at least eight characters")
	}
	hash, err := api.HashPassword(args[1])
	if err != nil {
		log.Fatalf("hash password: %v", err)
	}
	if _, err := store.GetUserByUsername(args[0]); err != nil {
		if _, err := store.CreateUser(args[0], hash, "admin"); err != nil {
			log.Fatalf("create user: %v", err)
		}
		fmt.Printf("Admin user %q created\n", args[0])
		return
	}
	if err := store.UpdateUserPassword(args[0], hash); err != nil {
		log.Fatalf("update password: %v", err)
	}
	fmt.Printf("Password updated for %q\n", args[0])
}
