"use client";

import { Check, X } from "lucide-react";
import { Popover } from "radix-ui";
import type { ChangeEvent, InputHTMLAttributes, Ref } from "react";
import { useState } from "react";
import { Input } from "#components/ui/input";
import { cn } from "#lib/utils";
import { isLongEnoughPassword, passwordHint } from "#lib/validation/auth";

export interface PasswordStrengthProps
	extends InputHTMLAttributes<HTMLInputElement> {
	ref?: Ref<HTMLInputElement>;
}

/** A new password's input, with the password rule beside it while focused. */
function PasswordStrength({
	className,
	id,
	ref,
	...props
}: PasswordStrengthProps) {
	const [password, setPassword] = useState("");
	const [isFocused, setIsFocused] = useState(false);
	const inputId = id || "password-strength";

	const met = isLongEnoughPassword(password);

	const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
		setPassword(e.target.value);
		props.onChange?.(e);
	};

	return (
		<div className="w-full">
			<Popover.Root open={isFocused}>
				<Popover.Anchor asChild>
					<Input
						id={inputId}
						name={inputId}
						type="password"
						autoComplete="new-password"
						className={className}
						ref={ref}
						value={password}
						onChange={handleChange}
						onFocus={() => setIsFocused(true)}
						onBlur={() => setIsFocused(false)}
						{...props}
					/>
				</Popover.Anchor>

				<Popover.Portal>
					<Popover.Content
						className="z-50 w-80 rounded-lg bg-popover p-4 shadow-(--shadow-md) border border-border"
						sideOffset={5}
						onOpenAutoFocus={(e) => e.preventDefault()}
					>
						<p
							data-tokens="applied"
							className={cn(
								"mb-0 flex items-center gap-x-2 text-sm transition-colors",
								met ? "text-success-text" : "text-muted-foreground",
							)}
						>
							{met ? (
								<Check className="shrink-0 size-4" aria-hidden="true" />
							) : (
								<X className="shrink-0 size-4" aria-hidden="true" />
							)}
							{passwordHint(password)}
						</p>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
}

export { PasswordStrength };
