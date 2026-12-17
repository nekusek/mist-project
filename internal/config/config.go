package config

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
)

type Config struct {
	ListenAddr    string `json:"listen_addr"`
	PublicURL     string `json:"public_url"`
	DataDir       string `json:"data_dir"`
	ImagesDir     string `json:"images_dir"`
	TFTPDir       string `json:"tftp_dir"`
	DBPath        string `json:"db_path"`
	JWTSecret     string `json:"jwt_secret"`
	AgentToken    string `json:"agent_token"`
	McastIface    string `json:"mcast_interface"`
	McastBasePort int    `json:"mcast_base_port"`
	GitHubRepo    string `json:"github_repo"`
	ConfigFile    string `json:"-"`
}

func Default() *Config {
	dataDir := "/var/lib/mist"
	return &Config{
		ListenAddr:    ":8080",
		PublicURL:     "http://localhost:8080",
		DataDir:       dataDir,
		ImagesDir:     filepath.Join(dataDir, "images"),
		TFTPDir:       filepath.Join(dataDir, "tftp"),
		DBPath:        filepath.Join(dataDir, "mist.db"),
		McastBasePort: 9000,
		GitHubRepo:    "nekusek/mist-project",
	}
}

func Load(configPath string) (*Config, error) {
	cfg := Default()
	cfg.ConfigFile = configPath

	if configPath != "" {
		if raw, err := os.ReadFile(configPath); err == nil {
			if err := json.Unmarshal(raw, cfg); err != nil {
				return nil, err
			}
		} else if !os.IsNotExist(err) {
			return nil, err
		}
	}

	applyEnv(cfg)

	if cfg.ImagesDir == "" {
		cfg.ImagesDir = filepath.Join(cfg.DataDir, "images")
	}
	if cfg.TFTPDir == "" {
		cfg.TFTPDir = filepath.Join(cfg.DataDir, "tftp")
	}
	if cfg.DBPath == "" {
		cfg.DBPath = filepath.Join(cfg.DataDir, "mist.db")
	}
	if cfg.JWTSecret == "" {
		cfg.JWTSecret = randomHex(32)
	}
	if cfg.AgentToken == "" {
		cfg.AgentToken = randomHex(24)
	}

	return cfg, nil
}

func (c *Config) Save() error {
	if c.ConfigFile == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(c.ConfigFile), 0o750); err != nil {
		return err
	}
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(c.ConfigFile, data, 0o600)
}

func applyEnv(cfg *Config) {
	if v := os.Getenv("MIST_LISTEN_ADDR"); v != "" {
		cfg.ListenAddr = v
	}
	if v := os.Getenv("MIST_PUBLIC_URL"); v != "" {
		cfg.PublicURL = v
	}
	if v := os.Getenv("MIST_DATA_DIR"); v != "" {
		cfg.DataDir = v
	}
	if v := os.Getenv("MIST_IMAGES_DIR"); v != "" {
		cfg.ImagesDir = v
	}
	if v := os.Getenv("MIST_TFTP_DIR"); v != "" {
		cfg.TFTPDir = v
	}
	if v := os.Getenv("MIST_DB_PATH"); v != "" {
		cfg.DBPath = v
	}
	if v := os.Getenv("MIST_JWT_SECRET"); v != "" {
		cfg.JWTSecret = v
	}
	if v := os.Getenv("MIST_AGENT_TOKEN"); v != "" {
		cfg.AgentToken = v
	}
	if v := os.Getenv("MIST_MCAST_IFACE"); v != "" {
		cfg.McastIface = v
	}
	if v := os.Getenv("MIST_MCAST_BASE_PORT"); v != "" {
		if p, err := strconv.Atoi(v); err == nil && p > 0 {
			cfg.McastBasePort = p
		}
	}
	if v := os.Getenv("MIST_GITHUB_REPO"); v != "" {
		cfg.GitHubRepo = v
	}
}

func randomHex(bytesLen int) string {
	b := make([]byte, bytesLen)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
