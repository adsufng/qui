/*
 * Copyright (c) 2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { Ellipsis, MessageSquareWarning } from "lucide-react"
import { useTranslation } from "react-i18next"

import { openProblemReport } from "@/components/problem-reports/open"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useProblemReportsAvailable } from "@/hooks/useProblemReportsAvailable"
import { AUTOMATION_ACTIVITY_ACTION_VALUES, type AutomationActivity, type ProblemReportSubject, type ProblemReportWorkflow } from "@/types"

function reasonCode(reason: string): ProblemReportWorkflow["reason"] {
  if (/timed? out|timeout|deadline exceeded/i.test(reason)) return "timeout"
  if (/permission denied|access denied|operation not permitted/i.test(reason)) return "permissionDenied"
  if (/no space left|disk full/i.test(reason)) return "noSpace"
  if (/connection refused/i.test(reason)) return "connectionRefused"
  if (/program is disabled/i.test(reason)) return "programDisabled"
  return "unknown"
}

function workflowSubject(activity: AutomationActivity, total?: number): ProblemReportSubject {
  const { action, outcome, createdAt, details } = activity
  if ((outcome !== "failed" && outcome !== "dry-run") || !AUTOMATION_ACTIVITY_ACTION_VALUES.includes(action) || !Number.isFinite(Date.parse(createdAt))) {
    return { startedFrom: "menu" }
  }
  const count = action === "dry_run_no_match" ? 0 : total ?? details?.count ?? (activity.hash ? 1 : undefined)
  return {
    startedFrom: "workflow",
    workflow: {
      action,
      outcome,
      scope: activity.ruleGlobal ? "global" : "instance",
      count: count !== undefined && Number.isSafeInteger(count) && count >= 0 ? count : undefined,
      createdAt: new Date(createdAt).toISOString(),
      dryRun: outcome === "dry-run",
      reason: activity.reason ? reasonCode(activity.reason) : undefined,
    },
  }
}

interface ActivityReportButtonProps {
  activity: AutomationActivity
  inDialog?: boolean
  total?: number
  expired?: boolean
}

export function ActivityReportButton({ activity, inDialog, total, expired }: ActivityReportButtonProps) {
  const { t } = useTranslation("common")
  const available = useProblemReportsAvailable()
  if (!available || (activity.outcome !== "failed" && activity.outcome !== "dry-run")) return null

  const report = () => openProblemReport(expired ? undefined : workflowSubject(activity, total))
  if (!inDialog && activity.outcome === "dry-run") {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="xs" aria-label={t("kit.moreActions")}><Ellipsis /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={report}><MessageSquareWarning />{t("problemReports.reportThis")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return (
    <Button type="button" variant="ghost" size="xs" onClick={report}>
      <MessageSquareWarning className="size-3.5" />
      {expired ? t("problemReports.reportProblem") : t("problemReports.reportThis")}
    </Button>
  )
}
