package api

import "testing"

func TestSettingsBounds(t *testing.T) {
	for _, tc := range []struct{ key, good, bad string }{
		{"max_active_tasks", "1000", "0"},
		{"session_hours", "168", "169"},
		{"registration_mode", "known", "yes"},
		{"host_prefix", "lab-", "pc X"},
		{"dual_boot", "ubuntu", "linux"},
		{"image_os", "linux", "ubuntu"},
		{"image_layout", "mbr", "dual"},
		{"image_zstd", "1", "20"},
		{"wol_broadcast", "192.0.2.255", "224.0.0.1"},
		{"mcast_addr", "239.1.2.3", "224.0.0.1"},
		{"mcast_group_start", "minimum", "none"},
		{"mcast_min_receivers", "1", "4097"},
		{"mcast_max_wait_sec", "3600", "9"},
		{"mcast_ttl", "255", "256"},
		{"mcast_interface", "", "no-such-interface-for-mist"},
		{"mcast_max_bitrate", "900m", "500 MB/s"},
	} {
		if !validSetting(tc.key, tc.good) || validSetting(tc.key, tc.bad) {
			t.Errorf("validation failed for %s", tc.key)
		}
	}
}
