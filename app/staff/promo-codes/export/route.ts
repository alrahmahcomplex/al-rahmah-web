import type { NextRequest } from "next/server"

import { exportTable } from "../../_table/take-out"
import { PROMO_SOURCE } from "../table-source"

// The Promo codes table's download (#817): the Export sheet posts here.
export const dynamic = "force-dynamic"
export const maxDuration = 60

export const POST = (request: NextRequest) => exportTable(PROMO_SOURCE, request)
