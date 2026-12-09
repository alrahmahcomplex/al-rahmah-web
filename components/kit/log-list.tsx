"use client"

import type { ReactNode } from "react"

import { Icon, type IconName } from "@/components/icons"

import "./kit.css"

/**
 * A day's log in five columns (Home's Activity log): Time, the icon, Task,
 * Details and Next, under quiet column names, with a thread between the
 * icons. Below 714.5px of its own width (Home at 760px) the column names go
 * and the details and the end move under the task.
 */
export function LogList({
  columns = ["Time", "Task", "Details", "Next"],
  busy = false,
  children,
}: {
  /** The column names over Time, Task, Details and Next. */
  columns?: readonly [ReactNode, ReactNode, ReactNode, ReactNode]
  /** While a new page loads. */
  busy?: boolean
  children: ReactNode
}) {
  const [time, task, details, next] = columns
  return (
    <div className="kit-log">
      <div className="kit-log-cols" aria-hidden="true">
        <span>{time}</span>
        <span />
        <span>{task}</span>
        <span>{details}</span>
        <span>{next}</span>
      </div>
      <ol className="kit-log-rows" aria-busy={busy || undefined}>
        {children}
      </ol>
    </div>
  )
}

/**
 * One row of a LogList. The whole row opens it on a click, and the task's
 * name is a real button for a keyboard; Lavender Chrome on hover. `before`
 * starts a group of rows with a quiet line across the columns, and cuts the
 * thread above the row.
 */
export function LogRow({
  time,
  icon,
  title,
  caption,
  openLabel,
  details,
  end,
  done,
  before,
  onOpen,
}: {
  time: ReactNode
  icon: IconName
  title: ReactNode
  caption: ReactNode
  /** The task button's name: what it is and that it opens. */
  openLabel: string
  details: ReactNode
  /** A small button for the next step. */
  end?: ReactNode
  /** Who took the step, with a tick, when there is none left. */
  done?: ReactNode
  /** A quiet line across the columns above the row, such as "Still waiting from earlier days". */
  before?: ReactNode
  onOpen: () => void
}) {
  return (
    <li className="kit-log-r" data-icon-host="" data-group-start={before ? "" : undefined} onClick={onOpen}>
      {before && <span className="kit-log-sep">{before}</span>}
      <span className="kit-log-t">{time}</span>
      <span className="kit-log-i">
        <span className="kit-log-ico">
          <Icon name={icon} size={18} />
        </span>
      </span>
      <button
        type="button"
        className="kit-log-n"
        aria-label={openLabel}
        onClick={(event) => {
          event.stopPropagation()
          onOpen()
        }}
      >
        <b>{title}</b>
        <small>{caption}</small>
      </button>
      <span className="kit-log-d">{details}</span>
      <span className="kit-log-a">
        {end ??
          (done && (
            <span className="kit-log-done">
              <Icon name="check" size={16} />
              {done}
            </span>
          ))}
      </span>
    </li>
  )
}
