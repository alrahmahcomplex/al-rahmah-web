// The kit (DESIGN.md, Components). Converted staff screens import from here.
// See README.md for what to use instead of the old parts.
export { FoldingButton, type FoldingButtonProps } from "./folding-button"
export { BackPill, Button, ButtonLink, RoundButton, RoundButtonLink, TextLink, type ButtonLinkProps, type ButtonProps, type ButtonSize, type ButtonVariant, type RoundButtonLinkProps, type RoundButtonProps, type TextLinkProps } from "./button"
export { Bento, type BentoProps } from "./bento"
export { Card, CardStickyFoot, InsetBox, TaskCard, type CardProps } from "./card"
export { ClosedCard, PersonCardHead, RecordHeader, RecordHeaderSkeleton, RecordSince, StepCard } from "./record-header"
export { AffectedList, ChangePreview, ChangePreviewList, ChangePreviewNone, ChangePreviewRow, OutcomeList, OutcomeRow } from "./previews"
export { SaveBar, type SaveBarProps } from "./save-bar"
export { ScrollBar } from "./scroll-bar"
export { ClassPicker, type ClassLevel } from "./class-picker"
export { StatCard, StatCardHoverButton, type StatCardProps, type StatTrend } from "./stat-card"
export { BarList, Chart, ChartAxis, ChartEmpty, ChartGrid, ColumnChart, LineChart, RingChart, Spark, spokenTip, type ChartMark, type ChartPoint, type ChartTip } from "./charts"
export { CountFigure, LinkTile, StatTile, StatTiles, TileGrid } from "./tiles"
export { ChipButtons, ChoiceTiles, DefaultTile, type ChipOption, type ChoiceOption, type ChoiceTilesProps } from "./choices"
export { NewBadge, RESULT_TONE, ResultTag, StatusChip, StatusWord, Tag, type TagTone } from "./chips"
export { KeyValueList, Note, Section, type KeyValueItem, type NoteTone } from "./details"
export { Field, FieldError, NamedField, type FieldProps, type FieldSize, type NamedFieldProps } from "./field"
export { FieldTable, type FieldTableColumn, type FieldTableProps } from "./field-table"
export { GuidedReveal, GuidedTask, type GuidedTaskFinished, type GuidedTaskProps } from "./guided-task"
export { FilterPills, type FilterLink, type FilterOption } from "./filter-pills"
export { CallGroup, CallList, CallRow, CaptionCut, CardCount, ListRow, RowEnd, SeatRow, type CallRowProps, type ListRowProps, type SeatRowProps } from "./list-row"
export { CompactItem, CompactList, ReviewRow, ReviewRows, type ReviewPair } from "./review-rows"
export { ContactBlock, ContactPeople, MoneyRow, TotalBand, Trail, WaitingRequest } from "./record-rows"
export { BringList, BringRow, MoveList, MoveRow, RankedList, RankedRow } from "./ranked-list"
export { LogList, LogRow } from "./log-list"
export { PersonList, PersonRow, RailCard, RailItem, TickLabel, TickList, TickText } from "./role-parts"
export { Eyebrow, PAGE_ACTIONS_ID, PageActions, PageHeader, TitleCount, TitleSchool, TitleTrail, type PageBack, type TrailStep } from "./page-header"
export { pageTitle } from "./page-title"
export { EmptyState, FinishedState, FinishMark, LoadingLine, LoadingState, SkeletonBlock, SkeletonHeader, SkeletonPage, type FinishedResult } from "./states"
export { BackButton, type BackButtonProps } from "./back-button"
export { GoBackOrHome, type GoBackOrHomeProps } from "./go-back-or-home"
export { cameFromNote, noteFor, PageTrail, useCameFromApp, useGoBack, type PageNote } from "./use-came-from-app"
export { useLatestAnswer } from "./use-latest-answer"
export { useOpenWithToday } from "./use-open-with-today"
export { useFreshOpen } from "./use-fresh-open"
export { useLastShown } from "./use-last-shown"
export { useCountdown } from "./use-countdown"
export { focusNextFrame } from "./focus"
export { useFocusFinishedTitle } from "./use-focus-title"
export { answerAgain } from "./repick"
export { prefersReducedMotion } from "./reduced-motion"
export { NoAccess, type AccessRequestState } from "./no-access"
export { StatusLine, type StatusTone } from "./status-line"
export { CardPart, EntryList, EntryMeta, SubHeading } from "./card-parts"
export { OtherSchoolCard, OtherSchoolLine, SCHOOL_NAME, type School } from "./school"
export { SIBLING_FEE_RULE, SiblingRows, type SiblingRow, type SiblingRowOther, type SiblingRowSeen } from "./sibling-rows"
export { AccessRequestCard } from "./access-request"
export { NameCell, Table, TableFigure, type TableColumn, type TablePick, type TableProps } from "./table"
export { SelectionBar } from "./selection-bar"
export { rainConfetti } from "./confetti"
export { ActionMenu, ActionMenuItem, FilterPopover, Popover, PopoverClose, PopoverRows, type PopoverProps } from "./popover"
export { InlineEditor, LockedFields, ReadWithEdit, Sheet, SheetDeleteSection, SheetFootCount, SheetSteps, type SheetPlacement, type SheetProps } from "./sheet"
export { toast, Toaster, type ToastTone } from "./toast"
export { copyWithToast } from "./copy-with-toast"
export { Select, type SelectOption, type SelectProps } from "./select"
export { TextArea, type TextAreaProps } from "./text-area"
export { Checkbox, Switch } from "./tick"
export { Tabs, TabSwitch, type TabLink, type TabPane } from "./tabs"
export { Pagination, pageWindow, type PaginationProps } from "./pagination"
export { Avatar, AvatarGroup, InitialsDisc, type AvatarSize, type AvatarTone } from "./avatar"
export { Tooltip } from "./tooltip"
export { StepSlider, type StepSliderProps } from "./step-slider"
export { Accordion, type AccordionItem } from "./accordion"
export { Calendar, DATE_WORDS, MonthGrid, type CalendarProps, type DateWords } from "./calendar"
export { DateField, DateTimeField, type DateFieldProps, type DateTimeFieldProps } from "./date-field"
export { Disclosure } from "./disclosure"
export { FilePicker } from "./file-picker"
export { Timeline, type TimelineItem, type TimelineTone } from "./timeline"
export { FilterMenu, type FilterMenuOption, type FilterMenuProps } from "./filter-menu"
export { CodeChip, CopyButton, type CodeChipProps } from "./code-chip"
export { KeyFacts, type KeyFact } from "./key-facts"
export { CodeBlock, type CodeBlockProps } from "./code-block"
export { MessageBox, MessageText, type MessageBoxProps } from "./message-box"
export { PasswordField, type PasswordFieldProps } from "./password-field"
export { StepTrack, StepTrackStopped, type StepTrackItem, type StepTrackState } from "./step-track"
export { MenuProfileRow, ProfileHeader, type MenuProfileRowProps } from "./menu-profile-row"
export { TopBarHomeOrBack, type TopBarHomeOrBackProps } from "./top-bar-home-or-back"
export {
  ChipPanel,
  ChipPicker,
  ChoicesPanel,
  ColumnHeader,
  DateChoice,
  DatePanel,
  FilterBar,
  FilterBarActions,
  FilterChoices,
  FilterField,
  FilterGroupsMenu,
  FilterLine,
  Highlight,
  ListFoot,
  PopFoot,
  RowsChip,
  SearchField,
  StickyTools,
  ToolsRow,
  type FilterChoice,
  type FilterGroup,
  type SortDirection,
} from "./list-tools"
export { ValueList, ValuePanel, valueShown, type ValueListProps } from "./value-list"
export { DEFAULT_ROWS, ROWS_CHOICES, parseRows, type RowsPerPage } from "./rows"
export { useRememberedRows } from "./use-remembered-rows"
export { useInBrowser } from "./use-in-browser"
export { scrollStageToTop } from "./stage-scroll"
export { ScrollToAnchor } from "./scroll-to-anchor"
export { KeyCap, KeyHint, type KeyCapProps, type KeyHintKey } from "./key-hint"
export { SearchResults, type SearchResultGroup, type SearchResultRow, type SearchResultsProps, type SearchResultsWords } from "./search-results"
export { Padlock, PADLOCK_ON_DESK, PadlockDefs, Seat, SEAT_VIEW_BOX, SeatDrawing, SeatShapes, useSvgId, type SeatInfo, type SeatKind, type SeatProps, type SeatShapesProps } from "./seat"
export { seatCount, seatLayout, type SeatLayout } from "./seat-layout"
export { ClassroomMap, type ClassroomMapProps } from "./classroom-map"
export { SeatTiles, type SeatTile } from "./seat-tiles"
export { SeatBar, StreamTable, type SeatCounts, type StreamTableRow, type StreamTableWords } from "./stream-table"
export { StreamMeter, StreamRow, StreamRows, type StreamRowProps } from "./stream-rows"
export { SeatCapsuleKey, SeatCapsules, type SeatCapsule, type SeatCapsuleKind } from "./seat-capsules"
export { CLASS_PICTURE_IMAGES, CLASS_PICTURE_WIDTH, ClassPicture, classPictureImage, type ClassPictureProps, type ClassPictureWords } from "./class-picture"
export { LabelledSearchBar, type LabelledSearchBarProps } from "./labelled-search-bar"
export { BrandLockup } from "./brand-lockup"
export { Shell, type ShellProps } from "./shell/shell"
export { BareShell } from "./shell/bare-shell"
export type { ShellItem, ShellSectionGroup, ShellSections } from "./shell/types"
export { AccountMenu, AccountMenuLabel, AccountMenuRule, AccountMenuSignOut, BellFrame, BellLine, CountPip, PersonPill, TopBarSearchField, TopBarSearchForm, type PersonPillProps, type TopBarSearchFieldProps } from "./shell/top-bar"
