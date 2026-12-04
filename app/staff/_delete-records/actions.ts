"use server"

import { revalidatePath } from "next/cache"

import { deleteRecord, DELETE_REASON_MAX, isDeleteKind, previewRecordDelete, type DeleteKind } from "@/lib/services/record-delete"
import { createClient } from "@/utils/supabase/server"

import type { DeleteOutcome, PreviewOutcome } from "./outcome"

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Server Actions take input from anyone who can post to them, so the shape
// is checked here; the database checks Delete records, the reach, the reason
// and the typed name.
export async function readDeletePreview(kind: DeleteKind, id: string): Promise<PreviewOutcome> {
  if (!isDeleteKind(kind) || typeof id !== "string" || !ID.test(id)) return { status: "refused", error: "not_found" }
  const result = await previewRecordDelete(await createClient(), kind, id)
  if (result.ok) return { status: "ready", preview: result.data }
  if (result.error === "already_deleted") return { status: "gone" }
  // A dry run never answers in_use: a schedule in use comes back blocked.
  if (result.error === "in_use") return { status: "refused", error: "unavailable" }
  return { status: "refused", error: result.error }
}

export async function deleteRecordAction(kind: DeleteKind, id: string, reason: string, confirm: string): Promise<DeleteOutcome> {
  if (!isDeleteKind(kind) || typeof id !== "string" || !ID.test(id)) return { status: "refused", error: "not_found" }
  if (typeof reason !== "string" || reason.trim() === "") return { status: "refused", error: "reason_required" }
  if (reason.trim().length > DELETE_REASON_MAX) return { status: "refused", error: "reason_too_long" }
  if (typeof confirm !== "string") return { status: "refused", error: "confirm_mismatch" }

  const result = await deleteRecord(await createClient(), kind, id, { reason: reason.trim(), confirm })
  if (result.ok || result.error === "already_deleted") {
    // Lists, counts, Reports and search all lose the record.
    revalidatePath("/staff", "layout")
    return { status: result.ok ? "deleted" : "gone" }
  }
  if (result.error === "in_use") return { status: "blocked", usedBy: result.usedBy }
  return { status: "refused", error: result.error }
}
