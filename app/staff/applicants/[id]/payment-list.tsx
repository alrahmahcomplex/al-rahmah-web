import { EntryList, MoneyRow, Tag } from "@/components/kit"
import { tzs } from "@/lib/format"
import { formatDate, tanzaniaTime, tanzaniaToday } from "@/lib/school-calendar"
import type { PaymentAdjustment } from "@/lib/services/payment-adjustments"
import { PAYMENT_TYPE_NAMES, type SchoolFeePayment } from "@/lib/services/school-fee-payments"
import type { SchoolFeeRefund } from "@/lib/services/school-fee-refunds"

import { AdjustPayment } from "./adjust-payment"
import { paymentSummary } from "./payment-text"

function by(name: string | null, at: string) {
  return `${name ?? "a former staff member"}, ${tanzaniaTime(at)}`
}

function adjustmentText(adjustment: PaymentAdjustment): string {
  if (adjustment.voided || adjustment.type === null || adjustment.paidOn === null) return `${adjustment.reason}: voided.`
  return `${adjustment.reason}: ${paymentSummary({ type: adjustment.type, amount: adjustment.amount, paidOn: adjustment.paidOn })}.`
}

// A lead's payments, newest first, each as it counts now. A payment that was
// adjusted lists its original entry and every adjustment beneath it, oldest
// first, with who made each and when. Adjust shows only when `canAdjust`:
// for staff who may record payments, on an open or a closed lead alike.
// Refunds (#590) come first: a refund closes the application, so it is the
// last money the school records for it.
export function PaymentList({
  leadId,
  payments,
  refunds = [],
  canAdjust,
}: {
  leadId: string
  payments: SchoolFeePayment[]
  refunds?: SchoolFeeRefund[]
  canAdjust: boolean
}) {
  const today = tanzaniaToday()
  return (
    <EntryList aria-label="Payments">
      {refunds.map((refund) => (
        <MoneyRow
          key={refund.id}
          title="Refund"
          tags={<Tag tone="line">Refund</Tag>}
          caption={<>Paid back {formatDate(refund.refundedOn)}. Recorded by {by(refund.recordedBy, refund.recordedAt)}.</>}
          amount={tzs(refund.amount)}
        />
      ))}
      {payments.map((payment) => {
        const shown = payment.effective ?? payment
        const adjusted = payment.adjustments.length > 0
        return (
          <MoneyRow
            key={payment.id}
            title={PAYMENT_TYPE_NAMES[shown.type]}
            tags={
              <>
                {payment.effective === null && <Tag tone="bad">Void</Tag>}
                {payment.effective !== null && adjusted && <Tag tone="line">Adjusted</Tag>}
              </>
            }
            caption={
              adjusted
                ? payment.effective === null
                  ? `No longer counts toward ${payment.type === "pre_form_one_fee" ? "the Pre-Form One fee" : "Total paid"}.`
                  : `Paid ${formatDate(shown.paidOn)}.`
                : <>Paid {formatDate(payment.paidOn)}. Recorded by {by(payment.recordedBy, payment.recordedAt)}.</>
            }
            amount={shown.amount === null ? "Waived" : tzs(shown.amount)}
            voided={payment.effective === null}
            action={
              canAdjust && (
                <AdjustPayment
                  leadId={leadId}
                  paymentId={payment.id}
                  original={{ type: payment.type, amount: payment.amount, paidOn: payment.paidOn }}
                  effective={payment.effective}
                  today={today}
                />
              )
            }
            trailLabel="Original entry and adjustments"
            trail={
              adjusted && (
                <>
                  <li>
                    <span className="kit-strong">Original entry: </span>
                    {paymentSummary(payment)}. Recorded by {by(payment.recordedBy, payment.recordedAt)}.
                  </li>
                  {payment.adjustments.map((adjustment) => (
                    <li key={adjustment.id}>
                      <span className="kit-strong">{adjustmentText(adjustment)}</span> Adjusted by{" "}
                      {by(adjustment.recordedBy, adjustment.recordedAt)}.
                      {adjustment.note && <span className="block whitespace-pre-line">Note: {adjustment.note}</span>}
                    </li>
                  ))}
                </>
              )
            }
          />
        )
      })}
    </EntryList>
  )
}
