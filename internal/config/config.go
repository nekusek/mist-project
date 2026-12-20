package config

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"maps"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Config struct {
	StoragePaths  map[string]string `json:"storage_paths,omitempty"`
	ListenAddr    string            `json:"listen_addr"`
	PublicURL     string            `json:"public_url"`
	DataDir       string            `json:"data_dir"`
	ImagesDir     string            `json:"images_dir"`
	TFTPDir       string            `json:"tftp_dir"`
	DBPath        string            `json:"db_path"`
	JWTSecret     string            `json:"jwt_secret"`
	AgentToken    string            `json:"agent_token"`
	McastIface    string            `json:"mcast_interface"`
	McastBasePort int               `json:"mcast_base_port"`
	GitHubRepo    string            `json:"github_repo"`
	PXEIface      string            `json:"pxe_interface,omitempty"`
	PXEMode       string            `json:"pxe_mode,omitempty"`
	DHCPStart     string            `json:"dhcp_start,omitempty"`
	DHCPEnd       string            `json:"dhcp_end,omitempty"`
	DHCPGateway   string            `json:"dhcp_gateway,omitempty"`
	DHCPDNS       string            `json:"dhcp_dns,omitempty"`
	TLSCert       string            `json:"tls_cert,omitempty"`
	TLSKey        string            `json:"tls_key,omitempty"`
	ConfigFile    string            `json:"-"`
}

func Default() *Config {
	dataDir := "/var/lib/mist"
	return &Config{
		ListenAddr:    ":80",
		PublicURL:     "http://localhost",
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
	cfg.ImagesDir, cfg.TFTPDir, cfg.DBPath = "", "", ""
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

	if cfg.DataDir == "" {
		return nil, errors.New("data_dir required")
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

func (c *Config) Save(writeOrigin bool) error {
	if c.ConfigFile == "" {
		return nil
	}
	path := c.ConfigFile
	raw, err := os.ReadFile(path)
	values := map[string]json.RawMessage{}
	if err == nil {
		if err = json.Unmarshal(raw, &values); err != nil || values == nil {
			return errors.New("invalid config")
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(path), 0750); err != nil {
		return err
	}
	changed := false
	for key, value := range map[string]string{"jwt_secret": c.JWTSecret, "agent_token": c.AgentToken, "public_url": c.PublicURL} {
		if os.Getenv("MIST_"+strings.ToUpper(key)) != "" {
			continue
		}
		var old string
		_ = json.Unmarshal(values[key], &old)
		if old == "" || (key == "public_url" && writeOrigin && old != value) {
			values[key], _ = json.Marshal(value)
			changed = true
		}
	}
	if !changed {
		return nil
	}
	data, err := json.MarshalIndent(values, "", "  ")
	if err != nil {
		return err
	}
	return replace(path, data, 0600)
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

func replace(path string, data []byte, mode os.FileMode) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".mist-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if _, err = f.Write(data); err != nil {
		return err
	}
	if err = f.Chmod(mode); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
func (c *Config) Validate() error {
	u, err := url.Parse(c.PublicURL)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.Trim(u.Path, "/") != "" || strings.ContainsAny(c.PublicURL, "$;|{}& #?") || (u.Scheme != "http" && u.Scheme != "https") {
		return errors.New("Expected a plain HTTP(S) origin")
	}
	_, listen, err := net.SplitHostPort(c.ListenAddr)
	port := u.Port()
	if port == "" {
		port = "80"
		if u.Scheme == "https" {
			port = "443"
		}
	}
	n, _ := strconv.Atoi(port)
	if err != nil || n < 1 || n > 65535 || listen != port {
		return errors.New("Public URL and listener ports must match")
	}
	if (c.TLSCert == "") != (c.TLSKey == "") || (u.Scheme == "https") != (c.TLSCert != "") {
		return errors.New("Configure both certificate and key for HTTPS")
	}
	if c.McastBasePort < 1024 || c.McastBasePort > 65436 || c.McastBasePort%2 != 0 {
		return errors.New("Invalid multicast base port")
	}
	return nil
}
func (c *Config) WriteChain() error {
	if err := c.Validate(); err != nil {
		return err
	}
	data := "#!ipxe\nchain --autofree " + strings.TrimRight(c.PublicURL, "/") + "/api/v1/ipxe/boot?mac=${netX/mac}&bootif=${netX/mac}&arch=${buildarch}&mode=${platform}\n"
	return replace(filepath.Join(c.TFTPDir, "mist.ipxe"), []byte(data), 0644)
}

// AddStoragePath saves just the new location. Reject stale in-memory storage
// settings rather than overwriting locations edited manually since startup.
func (c *Config) AddStoragePath(name, dir string) error {
	raw, err := os.ReadFile(c.ConfigFile)
	if err != nil {
		return err
	}
	var values map[string]json.RawMessage
	if err = json.Unmarshal(raw, &values); err != nil || values == nil {
		return errors.New("invalid config")
	}
	var paths map[string]string
	if data, ok := values["storage_paths"]; ok {
		if err = json.Unmarshal(data, &paths); err != nil {
			return err
		}
	}
	if !maps.Equal(c.StoragePaths, paths) || paths[name] != "" {
		return errors.New("storage configuration changed")
	}
	if paths == nil {
		paths = map[string]string{}
	}
	paths[name] = dir
	values["storage_paths"], err = json.Marshal(paths)
	if err != nil {
		return err
	}
	data, err := json.MarshalIndent(values, "", "  ")
	if err != nil {
		return err
	}
	if err = replace(c.ConfigFile, data, 0600); err != nil {
		return err
	}
	c.StoragePaths = paths
	return nil
}
