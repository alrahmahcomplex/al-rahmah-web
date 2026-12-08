// Saving through a Server Action (kit inventory #508, step 4). A request can
// be lost on the way: the connection drops, or the reply never comes. The
// save may still have gone through, so a lost request never says it failed;
// it says to check.

/** What a lost save says when nothing more specific fits. */
export const SAVE_LOST = "The change could not be confirmed. Check your connection, reload the page and see whether it was saved."

/** The action's answer, or `lost` when the request throws. */
export async function orLost<T>(action: () => Promise<T>, lost: T): Promise<T> {
  try {
    return await action()
  } catch {
    return lost
  }
}
