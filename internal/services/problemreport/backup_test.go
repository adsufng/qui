// Copyright (c) 2025-2026, s0up and the autobrr contributors.
// SPDX-License-Identifier: GPL-2.0-or-later

package problemreport

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestBackupSummaryKeepsKnownValuesOnly(t *testing.T) {
	for _, input := range []string{
		`{"operation":"backup","kind":"daily","startedAt":"2026-12-10T01:30:00Z","completed":0,"partial":false,"reason":"noSpace","manifest":{"name":"private"}}`,
		`{"operation":"dryRun","stage":"planning","reason":"planFailed"}`,
	} {
		var summary BackupSummary
		if err := json.Unmarshal([]byte(input), &summary); err != nil || !summary.valid() {
			t.Fatalf("rejected summary %s: %v", input, err)
		}
		body, err := json.Marshal(summary)
		if err != nil {
			t.Fatal(err)
		}
		var got, want map[string]any
		if err := json.Unmarshal(body, &got); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal([]byte(input), &want); err != nil {
			t.Fatal(err)
		}
		delete(want, "manifest")
		if !reflect.DeepEqual(got, want) {
			t.Errorf("unexpected backup summary: %s", body)
		}
	}
}

func TestBackupSummaryRejectsFreeText(t *testing.T) {
	for _, summary := range []BackupSummary{
		{Operation: "private", Reason: "unknown"},
		{Operation: "backup", Kind: "private", Reason: "timeout"},
		{Operation: "restore", Stage: "private", Reason: "missingData"},
		{Operation: "dryRun", Stage: "planning", Reason: "private"},
	} {
		if summary.valid() {
			t.Errorf("accepted free text in %+v", summary)
		}
	}
}
