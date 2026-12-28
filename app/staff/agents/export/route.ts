import type { NextRequest } from "next/server"

import { exportTable } from "../../_table/take-out"
import { AGENTS_SOURCE } from "../table-source"

// The Marketing Agents table's download (#818): the Export sheet posts here.
export const dynamic = "force-dynamic"
export const maxDuration = 60

export const POST = (request: NextRequest) => exportTable(AGENTS_SOURCE, request)
