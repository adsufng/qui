/*
 * Copyright (c) 2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { getRestoreSummaryCounts } from "@/lib/backup-restore"
import type { BackupRun, ProblemReportBackup, RestoreResult, RestoreStage } from "@/types"

function reason(message: string): ProblemReportBackup["reason"] {
  if (/permission denied|access is denied|forbidden/i.test(message)) return "permissionDenied"
  if (/no space left|disk full|insufficient space/i.test(message)) return "noSpace"
  if (/timeout|timed out|deadline exceeded/i.test(message)) return "timeout"
  if (/unavailable|not configured|connection refused|failed to fetch/i.test(message)) return "unavailable"
  if (/missing torrent blob|not found|no such file/i.test(message)) return "missingData"
  if (/interrupted by application restart/i.test(message)) return "interrupted"
  if (/failed to build restore plan/i.test(message)) return "planFailed"
  return "unknown"
}

function canceled(message: string) {
  return /(?:^|:\s*)(?:(?:context|request|operation|backup|restore) )?(?:cancell?ed|aborted)\b|\b(?:cancell?ed|aborted) by (?:the )?user\b/i.test(message)
}

function backupStage(message: string): ProblemReportBackup["stage"] {
  if (message.startsWith("failed to load backup settings")) return "settings"
  if (message.startsWith("failed to load categories")) return "categories"
  if (message.startsWith("failed to load tags")) return "tags"
  if (/^(failed to load torrents|export torrent|cache torrent blob)/.test(message)) return "torrents"
  if (/^(failed to prepare backup directory|backup directory not configured)/.test(message)) return "storage"
  if (message.startsWith("marshal manifest")) return "manifest"
}

export function backupFailure(run: BackupRun): ProblemReportBackup | undefined {
  const message = run.errorMessage ?? ""
  if (run.status !== "failed" || canceled(message)) return
  return {
    operation: "backup",
    kind: ["manual", "hourly", "daily", "weekly", "monthly", "import"].includes(run.kind) ? run.kind : undefined,
    stage: backupStage(message),
    requestedAt: run.requestedAt,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    completed: run.progressCurrent,
    total: run.progressTotal ?? (run.torrentCount > 0 ? run.torrentCount : undefined),
    reason: reason(message),
  }
}

export function restorePlanFailure(error: unknown, startedAt: string): ProblemReportBackup | undefined {
  const message = error instanceof Error ? error.message : ""
  if ((error instanceof Error && error.name === "AbortError") || canceled(message)) return
  return {
    operation: "restore",
    stage: "planning",
    startedAt,
    completedAt: new Date().toISOString(),
    reason: reason(message),
  }
}

function restoreStage(operation: string): RestoreStage | undefined {
  switch (operation) {
    case "create_category": case "update_category": case "delete_category": return "categories"
    case "create_tag": case "delete_tag": return "tags"
    case "add_torrent": case "delete_torrent": case "set_category": case "set_tags": return "torrents"
  }
}

export function restoreFailure(result: RestoreResult, startedAt: string): ProblemReportBackup | undefined {
  const first = result.errors?.find(error => !canceled(error.message))
  if (!first) return

  let completed: number | undefined
  if (!result.dryRun && result.applied) {
    const { categories, tags, torrents } = getRestoreSummaryCounts(result)
    completed = categories.created + categories.updated + categories.deleted + tags.created + tags.deleted
      + torrents.added + torrents.updated + torrents.deleted
  }
  return {
    operation: result.dryRun ? "dryRun" : "restore",
    stage: restoreStage(first.operation),
    startedAt,
    completedAt: new Date().toISOString(),
    completed,
    errors: result.errors?.length,
    partial: completed === undefined ? undefined : completed > 0,
    reason: reason(first.message),
  }
}
