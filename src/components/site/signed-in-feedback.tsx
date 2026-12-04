"use client";

import { SignedIn } from "@clerk/nextjs";
import { FeedbackPrompt } from "@/components/feedback/feedback-prompt";

export function SignedInFeedback() {
  return (
    <SignedIn>
      <FeedbackPrompt />
    </SignedIn>
  );
}
