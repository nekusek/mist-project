package api

import (
	"net/http"
	"strconv"
)

func (s *Server) handleGroups(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		groups, err := s.store.ListHostGroups()
		if err != nil {
			writeError(w, 500, "Could not read groups")
			return
		}
		writeJSON(w, 200, groups)
		return
	}
	var id int64
	if r.Method != http.MethodPost {
		var err error
		id, err = parseIDParam(r, "id")
		if err != nil || id < 1 {
			writeError(w, 400, "Invalid group")
			return
		}
	}
	if r.Method == http.MethodDelete {
		if err := s.store.DeleteHostGroup(id); err != nil {
			writeError(w, 404, "Group unavailable")
			return
		}
		s.store.AddAuditLog(currentUsername(r), "group_delete", strconv.FormatInt(id, 10), "", r.RemoteAddr)
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	var req struct {
		Name    string  `json:"name"`
		HostIDs []int64 `json:"host_ids"`
	}
	if decodeJSON(r, &req) != nil {
		writeError(w, 400, "Invalid group")
		return
	}
	group, err := s.store.SaveHostGroup(id, req.Name, req.HostIDs)
	if err != nil {
		writeError(w, 409, "Check the group name and selected computers")
		return
	}
	s.store.AddAuditLog(currentUsername(r), "group_save", group.Name, strconv.Itoa(len(group.HostIDs)), r.RemoteAddr)
	writeJSON(w, 200, group)
}
