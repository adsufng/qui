// Copyright (c) 2025-2026, s0up and the autobrr contributors.
// SPDX-License-Identifier: GPL-2.0-or-later

package problemreport

import (
	"slices"
	"time"
)

type BackupSummary struct {
	Operation   string    `json:"operation"`
	Kind        string    `json:"kind,omitempty"`
	Stage       string    `json:"stage,omitempty"`
	RequestedAt time.Time `json:"requestedAt,omitzero"`
	StartedAt   time.Time `json:"startedAt,omitzero"`
	CompletedAt time.Time `json:"completedAt,omitzero"`
	Completed   *uint     `json:"completed,omitempty"`
	Total       *uint     `json:"total,omitempty"`
	Errors      *uint     `json:"errors,omitempty"`
	Partial     *bool     `json:"partial,omitempty"`
	Reason      string    `json:"reason"`
}

func (b BackupSummary) valid() bool {
	return slices.Contains([]string{"backup", "restore", "dryRun"}, b.Operation) &&
		slices.Contains([]string{"", "hourly", "daily", "weekly", "monthly", "manual", "import"}, b.Kind) &&
		slices.Contains([]string{"", "planning", "categories", "tags", "torrents", "settings", "storage", "manifest"}, b.Stage) &&
		slices.Contains([]string{"permissionDenied", "noSpace", "timeout", "unavailable", "missingData", "interrupted", "planFailed", "unknown"}, b.Reason)
}
