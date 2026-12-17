package models

import "time"

type User struct {
	ID           int64     `json:"id"`
	Username     string    `json:"username"`
	PasswordHash string    `json:"-"`
	Role         string    `json:"role"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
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

type Host struct {
	ID            int64      `json:"id"`
	Name          string     `json:"name"`
	RoomID        *int64     `json:"room_id"`
	RoomName      string     `json:"room_name,omitempty"`
	PrimaryMAC    string     `json:"primary_mac"`
	IPAddress     string     `json:"ip_address"`
	ImageID       *int64     `json:"image_id"`
	Arch          string     `json:"arch"`
	BootMode      string     `json:"boot_mode"`
	Manufacturer  string     `json:"manufacturer"`
	ProductName   string     `json:"product_name"`
	SerialNumber  string     `json:"serial_number"`
	CPUModel      string     `json:"cpu_model"`
	RAMBytes      int64      `json:"ram_bytes"`
	DiskModel     string     `json:"disk_model"`
	DiskSizeBytes int64      `json:"disk_size_bytes"`
	NICs          []HostNIC  `json:"nics,omitempty"`
	LastSeenAt    *time.Time `json:"last_seen_at"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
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
	SchemaVersion int              `json:"schema_version"`
	DiskLayout    string           `json:"disk_layout"`
	SourceDisk    string           `json:"source_disk"`
	DiskSizeBytes int64            `json:"disk_size_bytes"`
	Compression   string           `json:"compression"`
	Partitions    []ImagePartition `json:"partitions"`
}

type Image struct {
	ID              int64          `json:"id"`
	Name            string         `json:"name"`
	Slug            string         `json:"slug"`
	OSType          string         `json:"os_type"`
	DiskLayout      string         `json:"disk_layout"`
	Resizable       bool           `json:"resizable"`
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
	Interface    string `json:"interface"`
	MinReceivers int    `json:"min_receivers"`
	MaxWaitSec   int    `json:"max_wait_sec"`
	MaxBitrate   string `json:"max_bitrate"`
	TTL          int    `json:"ttl"`
}
