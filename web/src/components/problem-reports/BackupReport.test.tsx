/*
 * Copyright (c) 2026, s0up and the autobrr contributors.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { HttpResponse, http } from "msw"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { _resetProblemReportDraftForTests } from "@/components/problem-reports/draft"
import { closeProblemReport } from "@/components/problem-reports/open"
import { ProblemReportDialogRoot } from "@/components/problem-reports/ProblemReportDialog"
import { TooltipProvider } from "@/components/ui/tooltip"
import { NARROW_PHONE_QUERY } from "@/hooks/useMediaQuery"
import "@/i18n"
import { InstanceBackups } from "@/pages/InstanceBackups"
import { BRRBIN_URL, sentReportList } from "@/test/brrbin"
import { server } from "@/test/msw/server"
import type { ProblemReportFacts, ProblemReportPayload } from "@/types"

vi.mock("@/contexts/SyncStreamContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/contexts/SyncStreamContext")>(),
  useActivityStream: () => {},
}))

const facts: ProblemReportFacts = {
  brrbinUrl: BRRBIN_URL,
  qui: { version: "1.2.3", startedAt: "2026-11-19T08:00:00Z", os: "linux", arch: "amd64", appContainer: false, database: "sqlite", logLevel: "DEBUG", experimentalFeatures: ["problemReports"] },
  instances: [],
  notices: [],
  logs: { warnings: [], all: [] },
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
})

afterEach(() => {
  act(() => closeProblemReport())
  vi.unstubAllGlobals()
  localStorage.clear()
  _resetProblemReportDraftForTests()
})

async function send(text: string, returnTo: HTMLElement) {
  fireEvent.change(await screen.findByRole("textbox", { name: "Your report" }), { target: { value: text } })
  fireEvent.click(screen.getByRole("button", { name: /^Send/ }))
  await waitFor(() => expect(document.activeElement).toBe(returnTo))
}

describe("Report this from backups", () => {
  const dates = { requestedAt: "2026-11-27T00:00:00Z", startedAt: "2026-11-27T00:01:00Z", completedAt: "2026-11-27T00:02:00Z" }
  const run = { id: 10, instanceId: 1, kind: "daily", status: "success", requestedBy: "scheduler", ...dates, totalBytes: 0, torrentCount: 0 }
  const details = { name: "Backup or restore details" }
  const reportThis = { name: "Report this" }

  function mountBackups(runs: object[], width = 390) {
    const reports: ProblemReportPayload[] = []
    const posts: string[] = []
    vi.stubGlobal("innerWidth", width)
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === NARROW_PHONE_QUERY ? width < 640 : query === "(min-width: 1024px)" && width >= 1024,
      addEventListener() {}, removeEventListener() {},
    }))
    server.use(
      http.get("*/api/application/info", () => HttpResponse.json({ experimentalFeatures: ["problemReports"], problemReports: true })),
      http.get("*/api/problem-reports/facts", () => HttpResponse.json(facts)),
      http.get("*/api/problem-reports/sender", () => HttpResponse.json({ anonymous: true })),
      http.get("*/api/problem-reports", () => HttpResponse.json(sentReportList())),
      http.post("*/api/problem-reports", async ({ request }) => {
        const report = JSON.parse((await request.formData()).get("report") as string) as ProblemReportPayload
        reports.push(report)
        return HttpResponse.json({ id: "r1", submissionId: report.submissionId, status: "received", text: report.text }, { status: 201 })
      }),
      http.get("*/api/instances", () => HttpResponse.json([{ id: 1, name: "A", host: "http://a.test", connected: true }])),
      http.get("*/api/instances/:id/capabilities", () => HttpResponse.json({ supportsTorrentExport: true })),
      http.get("*/api/instances/:id/backups/settings", () => HttpResponse.json({ instanceId: 1, enabled: true, dailyEnabled: true, keepDaily: 7 })),
      http.get("*/api/instances/:id/backups/runs", () => HttpResponse.json({ runs, hasMore: false })),
      http.post("*/api/instances/:id/backups/*", ({ request }) => {
        posts.push(new URL(request.url).pathname)
      })
    )
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
    render(
      <RouterContextProvider router={router}>
        <QueryClientProvider client={client}>
          <TooltipProvider>
            <InstanceBackups />
            <ProblemReportDialogRoot />
          </TooltipProvider>
        </QueryClientProvider>
      </RouterContextProvider>
    )
    return { reports, posts }
  }

  it("offers only the failed daily run and sends its timing with unknown progress on a wide screen", async () => {
    const { reports, posts } = mountBackups([
      { ...run, status: "failed", manifestPath: "/private/archive.zip", errorMessage: "open /private/archive.zip: no space left on device" },
      ...["canceled", "running", "pending", "success"].map((status, i) => ({ ...run, id: i + 11, status })),
    ], 1440)
    const trigger = await screen.findByRole("button", reportThis)
    fireEvent.click(trigger)
    const preview = await screen.findByRole("complementary", { name: "What gets sent" })
    expect((await within(preview).findByRole("checkbox", details)).getAttribute("aria-checked")).toBe("true")
    const dialog = screen.getByRole("dialog")
    expect(dialog.textContent).toContain("Stage: Unknown · Not enough disk space")
    expect(dialog.textContent).toContain("Processed: Unknown of Unknown")
    expect(dialog.textContent).not.toContain("/private")
    await send("Daily backup stopped", trigger)
    expect(reports[0].startedFrom).toBe("backup")
    expect(reports[0].backup).toEqual({ operation: "backup", kind: "daily", ...dates, reason: "noSpace" })
    expect(JSON.stringify(reports)).not.toContain("/private")
    expect(posts).toEqual([])
  })

  it("returns to the planning error on dismissal and omits the unchecked summary from preview and delivery", async () => {
    const error = "failed to build restore plan for /private/manifest.json"
    server.use(http.post("*/api/instances/:id/backups/runs/:runId/restore/preview", () => HttpResponse.json({ error }, { status: 500 })))
    const { reports, posts } = mountBackups([run])
    fireEvent.click(await screen.findByRole("button", { name: "Restore from latest" }))
    await screen.findByText(error)
    const trigger = await screen.findByRole("button", reportThis)
    fireEvent.click(trigger)
    await screen.findByRole("checkbox", details)
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Your report" }), { key: "Escape" })
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(screen.getByText(error)).toBeTruthy()
    expect(reports).toHaveLength(0)

    fireEvent.click(trigger)
    const toggle = await screen.findByRole("checkbox", details)
    fireEvent.click(screen.getByRole("button", { name: "Details" }))
    const dialog = screen.getByRole("dialog", { name: "Report a problem" })
    expect(dialog.textContent).toContain("Stage: Planning · Could not build the restore plan")
    expect(dialog.textContent).not.toContain("/private")
    fireEvent.click(toggle)
    expect(dialog.textContent).not.toContain("Stage: Planning")
    await send("Something else broke", trigger)
    expect(reports[0].startedFrom).toBe("menu")
    expect(reports[0]).not.toHaveProperty("backup")
    expect(JSON.stringify(reports)).not.toContain("/private")
    expect(screen.getByText(error)).toBeTruthy()
    expect(posts).toEqual(["/api/instances/1/backups/runs/10/restore/preview"])
  })

  it("reports only applied changes and returns to the partial restore without retrying it", async () => {
    const plan = {
      mode: "incremental", runId: 10, instanceId: 1, categories: {}, tags: { create: [{ name: "private-tag" }] },
      torrents: { add: [{ manifest: { hash: "a".repeat(40), name: "private-item", savePath: "/private", sizeBytes: 1024 } }] },
    }
    server.use(
      http.post("*/api/instances/:id/backups/runs/:runId/restore/preview", () => HttpResponse.json(plan)),
      http.post("*/api/instances/:id/backups/runs/:runId/restore", () => HttpResponse.json({
        mode: plan.mode, runId: 10, instanceId: 1, dryRun: false, plan,
        applied: { categories: {}, tags: { created: ["private-tag"] }, torrents: {} },
        errors: [{ operation: "add_torrent", target: "private-target", message: "permission denied at /private" }],
      }))
    )
    const { reports, posts } = mountBackups([run])
    fireEvent.click(await screen.findByRole("button", { name: "Restore from latest" }))
    await screen.findByText("private-item")
    fireEvent.click(screen.getByRole("switch", { name: "Dry run" }))
    fireEvent.click(screen.getByRole("button", { name: "Execute restore" }))
    fireEvent.click(await screen.findByRole("button", { name: /^Restore: add/ }))
    const trigger = await screen.findByRole("button", reportThis)
    fireEvent.click(trigger)
    await screen.findByRole("checkbox", details)
    const dialog = screen.getByRole("dialog", { name: "Report a problem" })
    expect(dialog.textContent).toContain("Partial restore")
    expect(dialog.textContent).toContain("Applied: 1 · Errors: 1")
    expect(dialog.textContent).not.toContain("private")
    await send("Only some changes were applied", trigger)
    expect(reports[0].startedFrom).toBe("backup")
    expect(reports[0].backup).toEqual({
      operation: "restore", stage: "torrents", completed: 1, errors: 1, partial: true, reason: "permissionDenied",
      startedAt: expect.any(String), completedAt: expect.any(String),
    })
    expect(JSON.stringify(reports)).not.toMatch(/private|"plan"|"manifest"|a{40}/)
    expect(screen.getByText(/private-target/)).toBeTruthy()
    expect(posts).toEqual(["/api/instances/1/backups/runs/10/restore/preview", "/api/instances/1/backups/runs/10/restore"])
  })
})
