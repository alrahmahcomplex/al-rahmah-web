"use client"

import { Card, CardStack, KeyValueList, PageStack, Table } from "@/components/kit"
import { formatCount, tzs } from "@/lib/format"
import { formatDate } from "@/lib/school-calendar"
import { BAND_NAMES, FEE_BANDS, type FeeBand, type FeeSchedule } from "@/lib/services/fees"

import { feeAnchor } from "../_new-shell/search-anchors"
import { bandClasses, INSTALMENTS } from "./format"

type Instalment = (typeof INSTALMENTS)[number]

// A year's schedule as read-only tables, for everyone who may read it.
export function ScheduleView({ schedule }: { schedule: FeeSchedule }) {
  return (
    <PageStack>
      <Card title="Annual school fees" titleId="fees-annual">
        <CardStack>
          <Table<FeeBand>
            label="Fees by band"
            rows={[...FEE_BANDS]}
            rowKey={(band) => band}
            columns={[
              {
                header: "Band",
                cell: (band) => (
                  <span className="fs-band" id={feeAnchor(band)}>
                    <b>{BAND_NAMES[band]}</b>
                    <small>{bandClasses(band)}</small>
                  </span>
                ),
              },
              { header: "Day (TZS)", align: "end", cell: (band) => formatCount(schedule.bands[band].day) },
              { header: "Boarding (TZS)", align: "end", cell: (band) => formatCount(schedule.bands[band].boarding) },
            ]}
          />
        </CardStack>
      </Card>

      <Card title="Instalments" titleId="fees-instalments">
        <CardStack>
          <Table<Instalment>
            label="Shares and due dates"
            rows={[...INSTALMENTS]}
            rowKey={([, key]) => key}
            columns={[
              { header: "Instalment", cell: ([label]) => label },
              { header: "Share", align: "end", cell: ([, key]) => `${schedule.split[key]}%` },
              { header: "Due", align: "end", cell: ([, key]) => formatDate(schedule.dueDates[key]) },
            ]}
          />
        </CardStack>
      </Card>

      <Card title="Deposit and programmes" titleId="fees-other">
        <CardStack>
          <KeyValueList
            className="fs-kv-end"
            items={[
              { key: "Minimum Initial deposit", value: tzs(schedule.minimumDeposit), numeric: true },
              { key: "Pre-Form One programme, Day", value: tzs(schedule.preFormOne.day), numeric: true },
              { key: "Pre-Form One programme, Boarding", value: tzs(schedule.preFormOne.boarding), numeric: true },
            ]}
          />
        </CardStack>
      </Card>
    </PageStack>
  )
}
