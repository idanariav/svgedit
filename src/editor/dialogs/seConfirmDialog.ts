// seConfirmDialog.ts — Confirm dialog (OK / Cancel)
import SePlainAlertDialog from './SePlainAlertDialog.ts'

const seConfirm = async (text: string, choices?: string[]): Promise<string | undefined> => {
  const dialog = new SePlainAlertDialog()
  dialog.textContent = text
  dialog.choices = (choices === undefined) ? ['Ok', 'Cancel'] : choices
  dialog.open()
  const response = await dialog.whenClosed()
  // dismissed without an answer, by whatever means, is Cancel: a caller goes on only when told to
  return response.choice ?? 'Cancel'
}

window.seConfirm = seConfirm
