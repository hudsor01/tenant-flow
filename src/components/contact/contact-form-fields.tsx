import { Mail, Phone } from "lucide-react";
import type { ChangeEvent } from "react";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { Input } from "#components/ui/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "#components/ui/input-group";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Textarea } from "#components/ui/textarea";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import type { ContactFormRequest } from "#types/domain";

/** Subjects the owner follows up on by email to agree a time. */
const TIME_REQUEST_SUBJECTS: ReadonlySet<string> = new Set([
	"Product Demo",
	"Call Request",
]);

interface ContactFormFieldsProps {
	formData: ContactFormRequest;
	errors: Record<string, string>;
	onInputChange: (field: keyof ContactFormRequest, value: string) => void;
}

export function ContactFormFields({
	formData,
	errors,
	onInputChange,
}: ContactFormFieldsProps) {
	// A demo or a call is set up by email: the message carries the times.
	const asksForTime = TIME_REQUEST_SUBJECTS.has(formData.subject);

	return (
		<>
			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				<Field data-invalid={Boolean(errors.name)}>
					<FieldLabel htmlFor="name">Full Name *</FieldLabel>
					<InputGroup>
						<InputGroupAddon align="inline-start">
							<Mail className="size-4" />
						</InputGroupAddon>
						<InputGroupInput
							id="name"
							name="name"
							type="text"
							autoComplete="name"
							maxLength={VALIDATION_LIMITS.CONTACT_FORM_NAME_MAX_LENGTH}
							value={formData.name}
							onChange={(e: ChangeEvent<HTMLInputElement>) =>
								onInputChange("name", e.target.value)
							}
							placeholder="Jane Doe"
							required
							aria-invalid={Boolean(errors.name)}
						/>
					</InputGroup>
					{errors.name && <FieldError>{errors.name}</FieldError>}
				</Field>

				<Field data-invalid={Boolean(errors.email)}>
					<FieldLabel htmlFor="email">Email Address *</FieldLabel>
					<InputGroup>
						<InputGroupAddon align="inline-start">
							<Mail className="size-4" />
						</InputGroupAddon>
						<InputGroupInput
							id="email"
							name="email"
							type="email"
							autoComplete="email"
							value={formData.email}
							onChange={(e: ChangeEvent<HTMLInputElement>) =>
								onInputChange("email", e.target.value)
							}
							placeholder="jane@example.com"
							required
							aria-invalid={Boolean(errors.email)}
						/>
					</InputGroup>
					{errors.email && <FieldError>{errors.email}</FieldError>}
				</Field>
			</div>

			<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
				<Field data-invalid={Boolean(errors.company)}>
					<FieldLabel htmlFor="company">Business name (optional)</FieldLabel>
					<Input
						id="company"
						name="organization"
						type="text"
						autoComplete="organization"
						maxLength={VALIDATION_LIMITS.CONTACT_FORM_COMPANY_MAX_LENGTH}
						value={formData.company || ""}
						onChange={(e: ChangeEvent<HTMLInputElement>) =>
							onInputChange("company", e.target.value)
						}
						placeholder="Doe Rentals LLC"
						aria-invalid={Boolean(errors.company)}
					/>
					{errors.company && <FieldError>{errors.company}</FieldError>}
				</Field>

				<Field data-invalid={Boolean(errors.phone)}>
					<FieldLabel htmlFor="phone">Phone Number</FieldLabel>
					<InputGroup>
						<InputGroupAddon align="inline-start">
							<Phone className="size-4" />
						</InputGroupAddon>
						<InputGroupInput
							id="phone"
							name="tel"
							type="tel"
							autoComplete="tel"
							maxLength={VALIDATION_LIMITS.CONTACT_FORM_PHONE_MAX_LENGTH}
							value={formData.phone || ""}
							onChange={(e: ChangeEvent<HTMLInputElement>) =>
								onInputChange("phone", e.target.value)
							}
							placeholder="+1 (555) 123-4567"
							aria-invalid={Boolean(errors.phone)}
						/>
					</InputGroup>
					{errors.phone && <FieldError>{errors.phone}</FieldError>}
				</Field>
			</div>

			<Field data-invalid={Boolean(errors.subject)}>
				<FieldLabel htmlFor="subject">I&apos;m interested in... *</FieldLabel>
				<Select
					name="subject"
					value={formData.subject}
					onValueChange={(value: string) => onInputChange("subject", value)}
					required
				>
					<SelectTrigger id="subject" aria-invalid={Boolean(errors.subject)}>
						<SelectValue placeholder="What brings you to TenantFlow?" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="Product Demo">
							Scheduling a product demo
						</SelectItem>
						<SelectItem value="Call Request">Booking a call</SelectItem>
						<SelectItem value="Pricing Information">
							Learning about pricing plans
						</SelectItem>
						<SelectItem value="Technical Support">
							Getting technical support
						</SelectItem>
						<SelectItem value="Partnership">
							Partnership opportunities
						</SelectItem>
						<SelectItem value="General Question">
							General questions about TenantFlow
						</SelectItem>
					</SelectContent>
				</Select>
				{errors.subject && <FieldError>{errors.subject}</FieldError>}
			</Field>

			<Field>
				<FieldLabel htmlFor="type">How did you hear about us?</FieldLabel>
				<Select
					name="referralSource"
					value={formData.type}
					onValueChange={(value: string) => onInputChange("type", value)}
				>
					<SelectTrigger id="type">
						<SelectValue placeholder="Please select" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="search">Google Search</SelectItem>
						<SelectItem value="social">Social Media</SelectItem>
						<SelectItem value="referral">Referral</SelectItem>
						<SelectItem value="sales">Sales Outreach</SelectItem>
						<SelectItem value="conference">Conference/Event</SelectItem>
						<SelectItem value="other">Other</SelectItem>
					</SelectContent>
				</Select>
			</Field>

			<Field data-invalid={Boolean(errors.message)}>
				<FieldLabel htmlFor="message">How can we help? *</FieldLabel>
				<Textarea
					id="message"
					name="message"
					autoComplete="off"
					maxLength={VALIDATION_LIMITS.CONTACT_FORM_MESSAGE_MAX_LENGTH}
					value={formData.message}
					onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
						onInputChange("message", e.target.value)
					}
					placeholder={
						asksForTime
							? "A few days and times that work for you, with your time zone, and anything you'd like to cover..."
							: "How many rentals you have, what you use today, and what you'd like to know about TenantFlow..."
					}
					required
					rows={5}
					className="resize-none"
					aria-invalid={Boolean(errors.message)}
				/>
				{asksForTime && !errors.message ? (
					<FieldDescription>
						We&apos;ll email you to confirm a time.
					</FieldDescription>
				) : null}
				{errors.message && <FieldError>{errors.message}</FieldError>}
			</Field>
		</>
	);
}
