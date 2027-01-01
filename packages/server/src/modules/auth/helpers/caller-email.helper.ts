/** A person who is signed in, member of a business or not. */
export type CallerIdentity = {
  userId: string;
  /** Their main address. An account only ever gets one that its owner proved to be theirs. */
  email: string | null;
};

export function normalizeEmail(email: string | null | undefined): string | null {
  return email?.trim().toLowerCase() || null;
}

/** Whether Google runs the mailbox. It never gives the address of one to another person. */
export function isGmailAddress(email: string): boolean {
  return /@(gmail|googlemail)\.com$/i.test(email);
}
