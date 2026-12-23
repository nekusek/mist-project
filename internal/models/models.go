package models

import "time"

type User struct {
	ID              int64     `json:"id"`
	Username        string    `json:"username"`
	InitialCodeHash string    `json:"-"`
	PasswordHash    string    `json:"-"`
	Role            string    `json:"role"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type Room struct {
	ID             int64     `json:"id"`
	Name           string    `json:"name"`
	Description    string    `json:"description"`
	SubnetCIDR     string    `json:"subnet_cidr"`
	BroadcastIP    string    `json:"broadcast_ip"`
	DefaultImageID *int64    `json:"default_image_id"`
	HostCount      int       `json:"host_count,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type HostNIC struct {
	ID            int64  `json:"id"`
	HostID        int64  `json:"host_id"`
	MACAddress    string `json:"mac_address"`
	InterfaceName string `json:"interface_name"`
	LinkSpeedMbps int    `json:"link_speed_mbps"`
	Driver        string `json:"driver"`
	IsPrimary     bool   `json:"is_primary"`
	LastCarrier   bool   `json:"last_carrier"`
}

// EFILoaders records loader paths on a fixed disk. A nil inventory means
// the disk has not been scanned or its EFI partition could not be read.
type EFILoaders struct {
	Windows bool `json:"windows"`
	Shim    bool `json:"shim"`
	GRUB    bool `json:"grub"`
}
type Disk struct {
	EFI       *EFILoaders `json:"efi,omitempty"`
	ID        string      `json:"id,omitempty"`
	Removable bool        `json:"rm,omitempty"`
	ReadOnly  bool        `json:"ro,omitempty"`
	Transport string      `json:"tran,omitempty"`
	Name      string      `json:"name"`
	Model     string      `json:"model"`
	Serial    string      `json:"serial"`
	Size      int64       `json:"size"`
}
type Host struct {
	LocalBoot       string     `json:"local_boot"`
	CaptureDiskID   string     `json:"capture_disk_id"`
	DeployDiskID    string     `json:"deploy_disk_id"`
	BoardModel      string     `json:"board_model"`
	Disks           []Disk     `json:"disks,omitempty"`
	ID              int64      `json:"id"`
	Name            string     `json:"name"`
	RoomID          *int64     `json:"room_id"`
	RoomName        string     `json:"room_name,omitempty"`
	PrimaryMAC      string     `json:"primary_mac"`
	IPAddress       string     `json:"ip_address"`
	ImageID         *int64     `json:"image_id"`
	Arch            string     `json:"arch"`
	BootMode        string     `json:"boot_mode"`
	Manufacturer    string     `json:"manufacturer"`
	ProductName     string     `json:"product_name"`
	SerialNumber    string     `json:"serial_number"`
	CPUModel        string     `json:"cpu_model"`
	RAMBytes        int64      `json:"ram_bytes"`
	DiskModel       string     `json:"disk_model"`
	DiskSizeBytes   int64      `json:"disk_size_bytes"`
	Notes           string     `json:"notes"`
	AssetTag        string     `json:"asset_tag"`
	Enabled         bool       `json:"enabled"`
	ADJoin          bool       `json:"ad_join"`
	ADDomain        string     `json:"ad_domain"`
	ADOU            string     `json:"ad_ou"`
	HostnameChanger bool       `json:"hostname_changer"`
	NICs            []HostNIC  `json:"nics,omitempty"`
	LastSeenAt      *time.Time `json:"last_seen_at"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

type ImagePartition struct {
	Number          int    `json:"number"`
	Device          string `json:"device"`
	FileName        string `json:"file_name"`
	Filesystem      string `json:"filesystem"`
	SizeBytes       int64  `json:"size_bytes"`
	CompressedBytes int64  `json:"compressed_bytes"`
	Label           string `json:"label,omitempty"`
	Flags           string `json:"flags,omitempty"`
	Resizable       bool   `json:"resizable"`
}

type ImageManifest struct {
	PartitionNumber int               `json:"partition_number,omitempty"`
	Generation      int64             `json:"generation,omitempty"`
	SHA256          map[string]string `json:"sha256,omitempty"`
	SectorSize      int               `json:"sector_size,omitempty"`

	SchemaVersion int              `json:"schema_version"`
	DiskLayout    string           `json:"disk_layout"`
	SourceDisk    string           `json:"source_disk"`
	DiskSizeBytes int64            `json:"disk_size_bytes"`
	Compression   string           `json:"compression"`
	Partitions    []ImagePartition `json:"partitions"`
}

type Image struct {
	Volume          string         `json:"volume,omitempty"`
	PartitionNumber int            `json:"partition_number,omitempty"`
	ID              int64          `json:"id"`
	Name            string         `json:"name"`
	Slug            string         `json:"slug"`
	OSType          string         `json:"os_type"`
	DiskLayout      string         `json:"disk_layout"`
	ImageType       string         `json:"image_type"`
	Resizable       bool           `json:"resizable"`
	IsProtected     bool           `json:"is_protected"`
	IsEnabled       bool           `json:"is_enabled"`
	ZstdLevel       int            `json:"zstd_level"`
	SizeBytes       int64          `json:"size_bytes"`
	CompressedBytes int64          `json:"compressed_bytes"`
	Compression     string         `json:"compression"`
	Description     string         `json:"description"`
	Manifest        *ImageManifest `json:"manifest,omitempty"`
	CapturedAt      *time.Time     `json:"captured_at"`
	CreatedAt       time.Time      `json:"created_at"`
	UpdatedAt       time.Time      `json:"updated_at"`
}

type MulticastSession struct {
	Name            string `json:"name"`
	BytesSent       int64  `json:"bytes_sent"`
	BytesTotal      int64  `json:"bytes_total"`
	AverageBps      int64  `json:"average_bps"`
	Retransmissions *int64 `json:"retransmissions"`

	ID               int64      `json:"id"`
	RoomID           *int64     `json:"room_id"`
	RoomName         string     `json:"room_name,omitempty"`
	ImageID          int64      `json:"image_id"`
	ImageName        string     `json:"image_name,omitempty"`
	Status           string     `json:"status"`
	InterfaceName    string     `json:"interface_name"`
	McastAddr        string     `json:"mcast_addr"`
	Port             int        `json:"port"`
	MinReceivers     int        `json:"min_receivers"`
	MaxWaitSec       int        `json:"max_wait_sec"`
	MaxBitrate       string     `json:"max_bitrate"`
	TTL              int        `json:"ttl"`
	ConnectedClients int        `json:"connected_clients"`
	CurrentPartition int        `json:"current_partition"`
	TotalPartitions  int        `json:"total_partitions"`
	ProgressPercent  float64    `json:"progress_percent"`
	SpeedBps         int64      `json:"speed_bps"`
	PID              int        `json:"pid"`
	ErrorMessage     string     `json:"error_message,omitempty"`
	StartedAt        *time.Time `json:"started_at"`
	FinishedAt       *time.Time `json:"finished_at"`
	CreatedAt        time.Time  `json:"created_at"`
}

type Task struct {
	DiskID         string `json:"-"`
	ReadyPartition int    `json:"ready_partition"`
	LinkSpeed      int    `json:"link_speed_mbps"`

	ID                 int64      `json:"id"`
	Type               string     `json:"type"`
	HostID             int64      `json:"host_id"`
	HostName           string     `json:"host_name,omitempty"`
	HostMAC            string     `json:"host_mac,omitempty"`
	RoomID             *int64     `json:"room_id"`
	ImageID            int64      `json:"image_id"`
	ImageName          string     `json:"image_name,omitempty"`
	MulticastSessionID *int64     `json:"multicast_session_id"`
	Status             string     `json:"status"`
	ProgressPercent    float64    `json:"progress_percent"`
	SpeedBps           int64      `json:"speed_bps"`
	BytesTransferred   int64      `json:"bytes_transferred"`
	BytesTotal         int64      `json:"bytes_total"`
	ETASeconds         int64      `json:"eta_seconds"`
	ActiveNIC          string     `json:"active_nic"`
	ActiveMAC          string     `json:"active_mac"`
	Token              string     `json:"-"`
	ErrorMessage       string     `json:"error_message,omitempty"`
	StartedAt          *time.Time `json:"started_at"`
	FinishedAt         *time.Time `json:"finished_at"`
	CreatedAt          time.Time  `json:"created_at"`
	UpdatedAt          time.Time  `json:"updated_at"`
}

type Snapin struct {
	ID          int64     `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	RunWith     string    `json:"run_with"`
	RunWithArgs string    `json:"run_with_args"`
	Command     string    `json:"command"`
	TimeoutSec  int       `json:"timeout_sec"`
	Enabled     bool      `json:"enabled"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type ScheduledTask struct {
	ID           int64      `json:"id"`
	Name         string     `json:"name"`
	Action       string     `json:"action"`
	TargetType   string     `json:"target_type"`
	TargetID     int64      `json:"target_id"`
	TargetName   string     `json:"target_name,omitempty"`
	ImageID      *int64     `json:"image_id"`
	ImageName    string     `json:"image_name,omitempty"`
	ScheduleType string     `json:"schedule_type"`
	RunAt        *time.Time `json:"run_at"`
	CronExpr     string     `json:"cron_expr"`
	WakeHosts    bool       `json:"wake_hosts"`
	Enabled      bool       `json:"enabled"`
	LastRunAt    *time.Time `json:"last_run_at"`
	CreatedAt    time.Time  `json:"created_at"`
}

type AuditLog struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	Action    string    `json:"action"`
	Target    string    `json:"target"`
	Detail    string    `json:"detail"`
	IPAddress string    `json:"ip_address"`
	CreatedAt time.Time `json:"created_at"`
}

type PXESettings struct {
	// Server policies are not writable through the PXE menu endpoint.
	RegistrationMode string `json:"-"`
	DualBoot         string `json:"-"`
	Extended         bool   `json:"extended"`
	Order            string `json:"order"`
	MenuTitle        string `json:"menu_title"`
	TimeoutSec       int    `json:"timeout_sec"`
	DefaultItem      string `json:"default_item"`
	Theme            string `json:"theme"`
	DeployPIN        string `json:"deploy_pin"`
	KernelArgs       string `json:"kernel_args"`
	ShowQuickImage   bool   `json:"show_quick_image"`
	ShowCapture      bool   `json:"show_capture"`
	ShowMulticast    bool   `json:"show_multicast"`
	ShowDiag         bool   `json:"show_diag"`
	UseBackground    bool   `json:"use_background"`
}

type BandwidthPoint struct {
	Timestamp int64 `json:"ts"`
	BytesSec  int64 `json:"bps"`
}

type ServiceStatus struct {
	Name   string `json:"name"`
	Active bool   `json:"active"`
	Detail string `json:"detail,omitempty"`
}

type DiskUsage struct {
	Path       string  `json:"path"`
	TotalBytes uint64  `json:"total_bytes"`
	UsedBytes  uint64  `json:"used_bytes"`
	FreeBytes  uint64  `json:"free_bytes"`
	UsedPct    float64 `json:"used_percent"`
}

type MulticastDefaults struct {
	Address      string `json:"address"`
	Interface    string `json:"interface"`
	MinReceivers int    `json:"min_receivers"`
	MaxWaitSec   int    `json:"max_wait_sec"`
	MaxBitrate   string `json:"max_bitrate"`
	TTL          int    `json:"ttl"`
}
