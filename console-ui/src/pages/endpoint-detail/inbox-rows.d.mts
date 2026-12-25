/** The columns of `unified_inbox_message` the conversation list reads. */
export interface InboxRow {
  channel_id: string
  channel_type: string
  channel_name?: string | null
  channel_parent_type?: string | null
  channel_parent_id?: string | null
  sender_name?: string | null
  content: string
  created_at: number
}
export function readInboxRows(
  request: <T>(req: { type: string; [key: string]: unknown }) => Promise<T>,
  account: { adapter: string; endpointId: string; pageSize: number },
): Promise<{ rows: InboxRow[]; complete: boolean }>
