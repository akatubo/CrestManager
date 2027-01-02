import type { FormEvent } from "react";

export const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

/** After a failed submit, move to the first field that needs changing. */
export const showFirstProblem = (event: FormEvent<HTMLFormElement>) => {
  const form = event.currentTarget;
  setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
};
