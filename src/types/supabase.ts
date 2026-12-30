export type Json =
	| string
	| number
	| boolean
	| null
	| { [key: string]: Json | undefined }
	| Json[];

export type Database = {
	// Allows to automatically instantiate createClient with right options
	// instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
	__InternalSupabase: {
		PostgrestVersion: "14.18";
	};
	public: {
		Tables: {
			activity: {
				Row: {
					activity_type: string;
					created_at: string | null;
					description: string | null;
					entity_id: string | null;
					entity_type: string | null;
					id: string;
					title: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					activity_type: string;
					created_at?: string | null;
					description?: string | null;
					entity_id?: string | null;
					entity_type?: string | null;
					id?: string;
					title: string;
					user_id: string;
				};
				Update: {
					activity_type?: string;
					created_at?: string | null;
					description?: string | null;
					entity_id?: string | null;
					entity_type?: string | null;
					id?: string;
					title?: string;
					user_id?: string;
				};
				Relationships: [];
			};
			ad_spend: {
				Row: {
					ad: string;
					ad_set: string;
					amount: number;
					campaign: string;
					created_at: string;
					day: string;
				};
				ComputedFields: never;
				Insert: {
					ad: string;
					ad_set: string;
					amount: number;
					campaign: string;
					created_at?: string;
					day: string;
				};
				Update: {
					ad?: string;
					ad_set?: string;
					amount?: number;
					campaign?: string;
					created_at?: string;
					day?: string;
				};
				Relationships: [];
			};
			analytics_events: {
				Row: {
					created_at: string;
					id: number;
					name: string;
					path: string | null;
					props: NonNullable<Json>;
					referrer_host: string | null;
					user_id: string | null;
					visit_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: never;
					name: string;
					path?: string | null;
					props?: NonNullable<Json>;
					referrer_host?: string | null;
					user_id?: string | null;
					visit_id?: string | null;
				};
				Update: {
					created_at?: string;
					id?: never;
					name?: string;
					path?: string | null;
					props?: NonNullable<Json>;
					referrer_host?: string | null;
					user_id?: string | null;
					visit_id?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "analytics_events_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			app_config: {
				Row: {
					key: string;
					updated_at: string;
					value: string;
				};
				ComputedFields: never;
				Insert: {
					key: string;
					updated_at?: string;
					value: string;
				};
				Update: {
					key?: string;
					updated_at?: string;
					value?: string;
				};
				Relationships: [];
			};
			bank_accounts: {
				Row: {
					columns: NonNullable<Json>;
					created_at: string;
					id: string;
					last_import_at: string;
					name: string;
					owner_user_id: string;
				};
				ComputedFields: never;
				Insert: {
					columns: NonNullable<Json>;
					created_at?: string;
					id?: string;
					last_import_at?: string;
					name: string;
					owner_user_id: string;
				};
				Update: {
					columns?: NonNullable<Json>;
					created_at?: string;
					id?: string;
					last_import_at?: string;
					name?: string;
					owner_user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "bank_accounts_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			bank_expense_matches: {
				Row: {
					created_at: string;
					expense_id: string;
					owner_user_id: string;
					recorded: boolean;
					transaction_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					expense_id: string;
					owner_user_id: string;
					recorded: boolean;
					transaction_id: string;
				};
				Update: {
					created_at?: string;
					expense_id?: string;
					owner_user_id?: string;
					recorded?: boolean;
					transaction_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "bank_expense_matches_expense_id_fkey";
						columns: ["expense_id"];
						isOneToOne: true;
						referencedRelation: "expenses";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_expense_matches_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_expense_matches_transaction_id_fkey";
						columns: ["transaction_id"];
						isOneToOne: true;
						referencedRelation: "bank_transactions";
						referencedColumns: ["id"];
					},
				];
			};
			bank_imports: {
				Row: {
					account_id: string;
					added: number;
					created_at: string;
					file_name: string;
					id: string;
					owner_user_id: string;
					repeated: number;
				};
				ComputedFields: never;
				Insert: {
					account_id: string;
					added: number;
					created_at?: string;
					file_name: string;
					id?: string;
					owner_user_id: string;
					repeated: number;
				};
				Update: {
					account_id?: string;
					added?: number;
					created_at?: string;
					file_name?: string;
					id?: string;
					owner_user_id?: string;
					repeated?: number;
				};
				Relationships: [
					{
						foreignKeyName: "bank_imports_account_id_fkey";
						columns: ["account_id"];
						isOneToOne: false;
						referencedRelation: "bank_accounts";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_imports_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			bank_matches: {
				Row: {
					created_at: string;
					owner_user_id: string;
					receipt_id: string;
					recorded: boolean;
					transaction_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					owner_user_id: string;
					receipt_id: string;
					recorded: boolean;
					transaction_id: string;
				};
				Update: {
					created_at?: string;
					owner_user_id?: string;
					receipt_id?: string;
					recorded?: boolean;
					transaction_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "bank_matches_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_matches_receipt_id_fkey";
						columns: ["receipt_id"];
						isOneToOne: true;
						referencedRelation: "rent_receipts";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_matches_transaction_id_fkey";
						columns: ["transaction_id"];
						isOneToOne: false;
						referencedRelation: "bank_transactions";
						referencedColumns: ["id"];
					},
				];
			};
			bank_transactions: {
				Row: {
					account_id: string;
					amount: number;
					created_at: string;
					description: string;
					id: string;
					ignored: boolean;
					import_id: string;
					line: number;
					occurrence: number;
					owner_user_id: string;
					posted_on: string;
				};
				ComputedFields: never;
				Insert: {
					account_id: string;
					amount: number;
					created_at?: string;
					description: string;
					id?: string;
					ignored?: boolean;
					import_id: string;
					line: number;
					occurrence: number;
					owner_user_id: string;
					posted_on: string;
				};
				Update: {
					account_id?: string;
					amount?: number;
					created_at?: string;
					description?: string;
					id?: string;
					ignored?: boolean;
					import_id?: string;
					line?: number;
					occurrence?: number;
					owner_user_id?: string;
					posted_on?: string;
				};
				Relationships: [
					{
						foreignKeyName: "bank_transactions_account_id_fkey";
						columns: ["account_id"];
						isOneToOne: false;
						referencedRelation: "bank_accounts";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_transactions_import_id_fkey";
						columns: ["import_id"];
						isOneToOne: false;
						referencedRelation: "bank_imports";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "bank_transactions_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			blog_rag_chunks: {
				Row: {
					content: string;
					created_at: string;
					embedding: string | null;
					id: string;
					metadata: NonNullable<Json>;
					source: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					content: string;
					created_at?: string;
					embedding?: string | null;
					id?: string;
					metadata?: NonNullable<Json>;
					source?: string | null;
					updated_at?: string;
				};
				Update: {
					content?: string;
					created_at?: string;
					embedding?: string | null;
					id?: string;
					metadata?: NonNullable<Json>;
					source?: string | null;
					updated_at?: string;
				};
				Relationships: [];
			};
			blogs: {
				Row: {
					author_user_id: string | null;
					canonical_url: string | null;
					category: string | null;
					content: string;
					created_at: string | null;
					excerpt: string | null;
					featured_image: string | null;
					id: string;
					meta_description: string | null;
					published_at: string | null;
					quality_score: number | null;
					reading_time: number | null;
					seo_title: string | null;
					slug: string;
					status: string | null;
					tags: string[] | null;
					title: string;
					updated_at: string | null;
					word_count: number | null;
				};
				ComputedFields: never;
				Insert: {
					author_user_id?: string | null;
					canonical_url?: string | null;
					category?: string | null;
					content: string;
					created_at?: string | null;
					excerpt?: string | null;
					featured_image?: string | null;
					id?: string;
					meta_description?: string | null;
					published_at?: string | null;
					quality_score?: number | null;
					reading_time?: never;
					seo_title?: string | null;
					slug: string;
					status?: string | null;
					tags?: string[] | null;
					title: string;
					updated_at?: string | null;
					word_count?: number | null;
				};
				Update: {
					author_user_id?: string | null;
					canonical_url?: string | null;
					category?: string | null;
					content?: string;
					created_at?: string | null;
					excerpt?: string | null;
					featured_image?: string | null;
					id?: string;
					meta_description?: string | null;
					published_at?: string | null;
					quality_score?: number | null;
					reading_time?: never;
					seo_title?: string | null;
					slug?: string;
					status?: string | null;
					tags?: string[] | null;
					title?: string;
					updated_at?: string | null;
					word_count?: number | null;
				};
				Relationships: [];
			};
			deposit_entries: {
				Row: {
					amount: number;
					created_at: string;
					description: string | null;
					entry_date: string;
					expense_id: string | null;
					held_where: string | null;
					id: string;
					inspection_room_id: string | null;
					kind: string;
					lease_id: string;
					owner_user_id: string;
					reason: string | null;
					rent_receipt_id: string | null;
					reverses_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					amount: number;
					created_at?: string;
					description?: string | null;
					entry_date: string;
					expense_id?: string | null;
					held_where?: string | null;
					id?: string;
					inspection_room_id?: string | null;
					kind: string;
					lease_id: string;
					owner_user_id: string;
					reason?: string | null;
					rent_receipt_id?: string | null;
					reverses_id?: string | null;
				};
				Update: {
					amount?: number;
					created_at?: string;
					description?: string | null;
					entry_date?: string;
					expense_id?: string | null;
					held_where?: string | null;
					id?: string;
					inspection_room_id?: string | null;
					kind?: string;
					lease_id?: string;
					owner_user_id?: string;
					reason?: string | null;
					rent_receipt_id?: string | null;
					reverses_id?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "deposit_entries_expense_id_fkey";
						columns: ["expense_id"];
						isOneToOne: false;
						referencedRelation: "expenses";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "deposit_entries_inspection_room_id_fkey";
						columns: ["inspection_room_id"];
						isOneToOne: false;
						referencedRelation: "inspection_rooms";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "deposit_entries_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "deposit_entries_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "deposit_entries_rent_receipt_id_fkey";
						columns: ["rent_receipt_id"];
						isOneToOne: false;
						referencedRelation: "rent_receipts";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "deposit_entries_reverses_id_fkey";
						columns: ["reverses_id"];
						isOneToOne: false;
						referencedRelation: "deposit_entries";
						referencedColumns: ["id"];
					},
				];
			};
			deposit_settlements: {
				Row: {
					created_at: string;
					lease_id: string;
					moved_out_on: string;
					owner_user_id: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					lease_id: string;
					moved_out_on: string;
					owner_user_id: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					lease_id?: string;
					moved_out_on?: string;
					owner_user_id?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "deposit_settlements_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: true;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "deposit_settlements_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			document_categories: {
				Row: {
					created_at: string;
					id: string;
					is_default: boolean;
					label: string;
					owner_user_id: string;
					slug: string;
					sort_order: number;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					is_default?: boolean;
					label: string;
					owner_user_id: string;
					slug: string;
					sort_order?: number;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					is_default?: boolean;
					label?: string;
					owner_user_id?: string;
					slug?: string;
					sort_order?: number;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "document_categories_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			document_template_definitions: {
				Row: {
					created_at: string;
					custom_fields: NonNullable<Json>;
					id: string;
					owner_user_id: string;
					template_key: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					custom_fields?: NonNullable<Json>;
					id?: string;
					owner_user_id: string;
					template_key: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					custom_fields?: NonNullable<Json>;
					id?: string;
					owner_user_id?: string;
					template_key?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "document_template_definitions_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			documents: {
				Row: {
					created_at: string | null;
					description: string | null;
					document_type: string;
					entity_id: string;
					entity_type: string;
					file_path: string;
					file_size: number | null;
					id: string;
					mime_type: string | null;
					owner_user_id: string | null;
					search_vector: unknown;
					storage_url: string;
					tags: string[] | null;
					title: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					description?: string | null;
					document_type?: string;
					entity_id: string;
					entity_type: string;
					file_path: string;
					file_size?: number | null;
					id?: string;
					mime_type?: string | null;
					owner_user_id?: string | null;
					search_vector?: unknown;
					storage_url: string;
					tags?: string[] | null;
					title?: string | null;
				};
				Update: {
					created_at?: string | null;
					description?: string | null;
					document_type?: string;
					entity_id?: string;
					entity_type?: string;
					file_path?: string;
					file_size?: number | null;
					id?: string;
					mime_type?: string | null;
					owner_user_id?: string | null;
					search_vector?: unknown;
					storage_url?: string;
					tags?: string[] | null;
					title?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "documents_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			email_deliverability: {
				Row: {
					event_at: string;
					event_type: string;
					id: string;
					message_id: string;
					raw_payload: NonNullable<Json>;
					received_at: string;
					recipient_email: string;
					template_tag: string | null;
				};
				ComputedFields: never;
				Insert: {
					event_at: string;
					event_type: string;
					id?: string;
					message_id: string;
					raw_payload?: NonNullable<Json>;
					received_at?: string;
					recipient_email: string;
					template_tag?: string | null;
				};
				Update: {
					event_at?: string;
					event_type?: string;
					id?: string;
					message_id?: string;
					raw_payload?: NonNullable<Json>;
					received_at?: string;
					recipient_email?: string;
					template_tag?: string | null;
				};
				Relationships: [];
			};
			email_deliverability_archive: {
				Row: {
					event_at: string;
					event_type: string;
					id: string;
					message_id: string;
					raw_payload: NonNullable<Json>;
					received_at: string;
					recipient_email: string;
					template_tag: string | null;
				};
				ComputedFields: never;
				Insert: {
					event_at: string;
					event_type: string;
					id?: string;
					message_id: string;
					raw_payload?: NonNullable<Json>;
					received_at?: string;
					recipient_email: string;
					template_tag?: string | null;
				};
				Update: {
					event_at?: string;
					event_type?: string;
					id?: string;
					message_id?: string;
					raw_payload?: NonNullable<Json>;
					received_at?: string;
					recipient_email?: string;
					template_tag?: string | null;
				};
				Relationships: [];
			};
			email_suppressions: {
				Row: {
					email: string;
					reason: string;
					suppressed_at: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					email: string;
					reason: string;
					suppressed_at?: string;
					updated_at?: string;
				};
				Update: {
					email?: string;
					reason?: string;
					suppressed_at?: string;
					updated_at?: string;
				};
				Relationships: [];
			};
			esign_events: {
				Row: {
					created_at: string;
					event_type: string;
					id: string;
					lease_id: string | null;
					owner_user_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					event_type?: string;
					id?: string;
					lease_id?: string | null;
					owner_user_id: string;
				};
				Update: {
					created_at?: string;
					event_type?: string;
					id?: string;
					lease_id?: string | null;
					owner_user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "esign_events_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "esign_events_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			expense_recurrences: {
				Row: {
					active: boolean;
					amount: number;
					category: string;
					created_at: string;
					description: string | null;
					end_date: string | null;
					frequency: string;
					id: string;
					next_due_date: string;
					owner_user_id: string;
					property_id: string;
					start_date: string;
					unit_id: string | null;
					updated_at: string;
					vendor_name: string | null;
				};
				ComputedFields: never;
				Insert: {
					active?: boolean;
					amount: number;
					category: string;
					created_at?: string;
					description?: string | null;
					end_date?: string | null;
					frequency: string;
					id?: string;
					next_due_date: string;
					owner_user_id: string;
					property_id: string;
					start_date: string;
					unit_id?: string | null;
					updated_at?: string;
					vendor_name?: string | null;
				};
				Update: {
					active?: boolean;
					amount?: number;
					category?: string;
					created_at?: string;
					description?: string | null;
					end_date?: string | null;
					frequency?: string;
					id?: string;
					next_due_date?: string;
					owner_user_id?: string;
					property_id?: string;
					start_date?: string;
					unit_id?: string | null;
					updated_at?: string;
					vendor_name?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "expense_recurrences_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "expense_recurrences_property_id_fkey";
						columns: ["property_id"];
						isOneToOne: false;
						referencedRelation: "properties";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "expense_recurrences_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
				];
			};
			expenses: {
				Row: {
					amount: number;
					category: string;
					created_at: string | null;
					description: string | null;
					expense_date: string;
					id: string;
					maintenance_request_id: string | null;
					owner_user_id: string;
					property_id: string;
					recurrence_id: string | null;
					status: string;
					unit_id: string | null;
					updated_at: string | null;
					vendor_name: string | null;
				};
				ComputedFields: never;
				Insert: {
					amount: number;
					category: string;
					created_at?: string | null;
					description?: string | null;
					expense_date: string;
					id?: string;
					maintenance_request_id?: string | null;
					owner_user_id: string;
					property_id: string;
					recurrence_id?: string | null;
					status?: string;
					unit_id?: string | null;
					updated_at?: string | null;
					vendor_name?: string | null;
				};
				Update: {
					amount?: number;
					category?: string;
					created_at?: string | null;
					description?: string | null;
					expense_date?: string;
					id?: string;
					maintenance_request_id?: string | null;
					owner_user_id?: string;
					property_id?: string;
					recurrence_id?: string | null;
					status?: string;
					unit_id?: string | null;
					updated_at?: string | null;
					vendor_name?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "expenses_maintenance_request_id_fkey";
						columns: ["maintenance_request_id"];
						isOneToOne: false;
						referencedRelation: "maintenance_requests";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "expenses_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "expenses_property_id_fkey";
						columns: ["property_id"];
						isOneToOne: false;
						referencedRelation: "properties";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "expenses_recurrence_id_fkey";
						columns: ["recurrence_id"];
						isOneToOne: false;
						referencedRelation: "expense_recurrences";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "expenses_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
				];
			};
			gate_events: {
				Row: {
					current_plan: string | null;
					current_status: string | null;
					feature: string;
					hit_at: string;
					id: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					current_plan?: string | null;
					current_status?: string | null;
					feature: string;
					hit_at?: string;
					id?: string;
					user_id: string;
				};
				Update: {
					current_plan?: string | null;
					current_status?: string | null;
					feature?: string;
					hit_at?: string;
					id?: string;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "gate_events_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			inspection_photos: {
				Row: {
					caption: string | null;
					created_at: string;
					file_name: string;
					file_size: number | null;
					id: string;
					inspection_id: string;
					inspection_room_id: string;
					mime_type: string;
					storage_path: string;
					updated_at: string;
					uploaded_by: string | null;
				};
				ComputedFields: never;
				Insert: {
					caption?: string | null;
					created_at?: string;
					file_name: string;
					file_size?: number | null;
					id?: string;
					inspection_id: string;
					inspection_room_id: string;
					mime_type?: string;
					storage_path: string;
					updated_at?: string;
					uploaded_by?: string | null;
				};
				Update: {
					caption?: string | null;
					created_at?: string;
					file_name?: string;
					file_size?: number | null;
					id?: string;
					inspection_id?: string;
					inspection_room_id?: string;
					mime_type?: string;
					storage_path?: string;
					updated_at?: string;
					uploaded_by?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "inspection_photos_inspection_id_fkey";
						columns: ["inspection_id"];
						isOneToOne: false;
						referencedRelation: "inspections";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "inspection_photos_inspection_room_id_fkey";
						columns: ["inspection_room_id"];
						isOneToOne: false;
						referencedRelation: "inspection_rooms";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "inspection_photos_uploaded_by_fkey";
						columns: ["uploaded_by"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			inspection_rooms: {
				Row: {
					condition_rating: string;
					created_at: string;
					id: string;
					inspection_id: string;
					notes: string | null;
					room_name: string;
					room_type: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					condition_rating?: string;
					created_at?: string;
					id?: string;
					inspection_id: string;
					notes?: string | null;
					room_name: string;
					room_type?: string;
					updated_at?: string;
				};
				Update: {
					condition_rating?: string;
					created_at?: string;
					id?: string;
					inspection_id?: string;
					notes?: string | null;
					room_name?: string;
					room_type?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "inspection_rooms_inspection_id_fkey";
						columns: ["inspection_id"];
						isOneToOne: false;
						referencedRelation: "inspections";
						referencedColumns: ["id"];
					},
				];
			};
			inspections: {
				Row: {
					completed_at: string | null;
					created_at: string;
					id: string;
					inspection_type: string;
					lease_id: string;
					overall_condition: string | null;
					owner_notes: string | null;
					owner_user_id: string;
					property_id: string;
					scheduled_date: string | null;
					status: string;
					tenant_notes: string | null;
					tenant_reviewed_at: string | null;
					tenant_signature_data: string | null;
					unit_id: string | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					completed_at?: string | null;
					created_at?: string;
					id?: string;
					inspection_type?: string;
					lease_id: string;
					overall_condition?: string | null;
					owner_notes?: string | null;
					owner_user_id: string;
					property_id: string;
					scheduled_date?: string | null;
					status?: string;
					tenant_notes?: string | null;
					tenant_reviewed_at?: string | null;
					tenant_signature_data?: string | null;
					unit_id?: string | null;
					updated_at?: string;
				};
				Update: {
					completed_at?: string | null;
					created_at?: string;
					id?: string;
					inspection_type?: string;
					lease_id?: string;
					overall_condition?: string | null;
					owner_notes?: string | null;
					owner_user_id?: string;
					property_id?: string;
					scheduled_date?: string | null;
					status?: string;
					tenant_notes?: string | null;
					tenant_reviewed_at?: string | null;
					tenant_signature_data?: string | null;
					unit_id?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "inspections_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "inspections_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "inspections_property_id_fkey";
						columns: ["property_id"];
						isOneToOne: false;
						referencedRelation: "properties";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "inspections_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
				];
			};
			lease_reminders: {
				Row: {
					attempt_count: number;
					claimed_at: string | null;
					created_at: string;
					delivered_at: string | null;
					delivery_status: string;
					id: string;
					lease_end_date: string;
					lease_id: string;
					reminder_type: string;
					resend_message_id: string | null;
					sent_at: string;
				};
				ComputedFields: never;
				Insert: {
					attempt_count?: number;
					claimed_at?: string | null;
					created_at?: string;
					delivered_at?: string | null;
					delivery_status?: string;
					id?: string;
					lease_end_date: string;
					lease_id: string;
					reminder_type: string;
					resend_message_id?: string | null;
					sent_at?: string;
				};
				Update: {
					attempt_count?: number;
					claimed_at?: string | null;
					created_at?: string;
					delivered_at?: string | null;
					delivery_status?: string;
					id?: string;
					lease_end_date?: string;
					lease_id?: string;
					reminder_type?: string;
					resend_message_id?: string | null;
					sent_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "lease_reminders_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
				];
			};
			lease_signing_tokens: {
				Row: {
					created_at: string;
					created_by: string;
					expires_at: string;
					id: string;
					lease_id: string;
					revoked_at: string | null;
					tenant_email: string;
					token_hash: string;
					used_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					created_by: string;
					expires_at: string;
					id?: string;
					lease_id: string;
					revoked_at?: string | null;
					tenant_email: string;
					token_hash: string;
					used_at?: string | null;
				};
				Update: {
					created_at?: string;
					created_by?: string;
					expires_at?: string;
					id?: string;
					lease_id?: string;
					revoked_at?: string | null;
					tenant_email?: string;
					token_hash?: string;
					used_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "lease_signing_tokens_created_by_fkey";
						columns: ["created_by"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "lease_signing_tokens_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
				];
			};
			lease_tenants: {
				Row: {
					created_at: string | null;
					id: string;
					is_primary: boolean | null;
					lease_id: string;
					responsibility_percentage: number;
					tenant_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					id?: string;
					is_primary?: boolean | null;
					lease_id: string;
					responsibility_percentage?: number;
					tenant_id: string;
				};
				Update: {
					created_at?: string | null;
					id?: string;
					is_primary?: boolean | null;
					lease_id?: string;
					responsibility_percentage?: number;
					tenant_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "lease_tenants_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "lease_tenants_tenant_id_fkey";
						columns: ["tenant_id"];
						isOneToOne: false;
						referencedRelation: "tenants";
						referencedColumns: ["id"];
					},
				];
			};
			leases: {
				Row: {
					created_at: string | null;
					end_date: string | null;
					governing_state: string | null;
					grace_period_days: number | null;
					id: string;
					immediate_family_members: string | null;
					landlord_notice_address: string | null;
					late_fee_amount: number | null;
					late_fee_days: number | null;
					lead_paint_disclosure_acknowledged: boolean | null;
					lease_status: string;
					ledger_start_date: string | null;
					max_occupants: number | null;
					owner_signature_consent_at: string | null;
					owner_signature_ip: string | null;
					owner_signature_method: string | null;
					owner_signature_user_agent: string | null;
					owner_signed_at: string | null;
					owner_user_id: string;
					payment_day: number;
					pet_deposit: number | null;
					pet_rent: number | null;
					pets_allowed: boolean | null;
					primary_tenant_id: string;
					property_built_before_1978: boolean | null;
					property_rules: string | null;
					rent_amount: number;
					rent_currency: string;
					security_deposit: number;
					sent_for_signature_at: string | null;
					signed_document_hash: string | null;
					signed_document_path: string | null;
					signed_lease_emailed_at: string | null;
					start_date: string;
					tenant_responsible_utilities: string[] | null;
					tenant_signature_consent_at: string | null;
					tenant_signature_ip: string | null;
					tenant_signature_method: string | null;
					tenant_signature_name: string | null;
					tenant_signature_user_agent: string | null;
					tenant_signed_at: string | null;
					unit_id: string;
					updated_at: string | null;
					utilities_included: string[] | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					end_date?: string | null;
					governing_state?: string | null;
					grace_period_days?: number | null;
					id?: string;
					immediate_family_members?: string | null;
					landlord_notice_address?: string | null;
					late_fee_amount?: number | null;
					late_fee_days?: number | null;
					lead_paint_disclosure_acknowledged?: boolean | null;
					lease_status?: string;
					ledger_start_date?: string | null;
					max_occupants?: number | null;
					owner_signature_consent_at?: string | null;
					owner_signature_ip?: string | null;
					owner_signature_method?: string | null;
					owner_signature_user_agent?: string | null;
					owner_signed_at?: string | null;
					owner_user_id: string;
					payment_day?: number;
					pet_deposit?: number | null;
					pet_rent?: number | null;
					pets_allowed?: boolean | null;
					primary_tenant_id: string;
					property_built_before_1978?: boolean | null;
					property_rules?: string | null;
					rent_amount: number;
					rent_currency?: string;
					security_deposit: number;
					sent_for_signature_at?: string | null;
					signed_document_hash?: string | null;
					signed_document_path?: string | null;
					signed_lease_emailed_at?: string | null;
					start_date: string;
					tenant_responsible_utilities?: string[] | null;
					tenant_signature_consent_at?: string | null;
					tenant_signature_ip?: string | null;
					tenant_signature_method?: string | null;
					tenant_signature_name?: string | null;
					tenant_signature_user_agent?: string | null;
					tenant_signed_at?: string | null;
					unit_id: string;
					updated_at?: string | null;
					utilities_included?: string[] | null;
				};
				Update: {
					created_at?: string | null;
					end_date?: string | null;
					governing_state?: string | null;
					grace_period_days?: number | null;
					id?: string;
					immediate_family_members?: string | null;
					landlord_notice_address?: string | null;
					late_fee_amount?: number | null;
					late_fee_days?: number | null;
					lead_paint_disclosure_acknowledged?: boolean | null;
					lease_status?: string;
					ledger_start_date?: string | null;
					max_occupants?: number | null;
					owner_signature_consent_at?: string | null;
					owner_signature_ip?: string | null;
					owner_signature_method?: string | null;
					owner_signature_user_agent?: string | null;
					owner_signed_at?: string | null;
					owner_user_id?: string;
					payment_day?: number;
					pet_deposit?: number | null;
					pet_rent?: number | null;
					pets_allowed?: boolean | null;
					primary_tenant_id?: string;
					property_built_before_1978?: boolean | null;
					property_rules?: string | null;
					rent_amount?: number;
					rent_currency?: string;
					security_deposit?: number;
					sent_for_signature_at?: string | null;
					signed_document_hash?: string | null;
					signed_document_path?: string | null;
					signed_lease_emailed_at?: string | null;
					start_date?: string;
					tenant_responsible_utilities?: string[] | null;
					tenant_signature_consent_at?: string | null;
					tenant_signature_ip?: string | null;
					tenant_signature_method?: string | null;
					tenant_signature_name?: string | null;
					tenant_signature_user_agent?: string | null;
					tenant_signed_at?: string | null;
					unit_id?: string;
					updated_at?: string | null;
					utilities_included?: string[] | null;
				};
				Relationships: [
					{
						foreignKeyName: "leases_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "leases_primary_tenant_id_fkey";
						columns: ["primary_tenant_id"];
						isOneToOne: false;
						referencedRelation: "tenants";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "leases_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
				];
			};
			legal_acceptances: {
				Row: {
					accepted_at: string;
					id: string;
					method: string;
					owner_user_id: string;
					privacy_version: string;
					terms_version: string;
				};
				ComputedFields: never;
				Insert: {
					accepted_at?: string;
					id?: string;
					method: string;
					owner_user_id: string;
					privacy_version: string;
					terms_version: string;
				};
				Update: {
					accepted_at?: string;
					id?: string;
					method?: string;
					owner_user_id?: string;
					privacy_version?: string;
					terms_version?: string;
				};
				Relationships: [
					{
						foreignKeyName: "legal_acceptances_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			maintenance_request_photos: {
				Row: {
					created_at: string;
					file_name: string;
					file_size: number | null;
					id: string;
					maintenance_request_id: string;
					mime_type: string;
					storage_path: string;
					uploaded_by: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					file_name: string;
					file_size?: number | null;
					id?: string;
					maintenance_request_id: string;
					mime_type?: string;
					storage_path: string;
					uploaded_by?: string | null;
				};
				Update: {
					created_at?: string;
					file_name?: string;
					file_size?: number | null;
					id?: string;
					maintenance_request_id?: string;
					mime_type?: string;
					storage_path?: string;
					uploaded_by?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "maintenance_request_photos_maintenance_request_id_fkey";
						columns: ["maintenance_request_id"];
						isOneToOne: false;
						referencedRelation: "maintenance_requests";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_request_photos_uploaded_by_fkey";
						columns: ["uploaded_by"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			maintenance_requests: {
				Row: {
					actual_cost: number | null;
					assigned_to: string | null;
					completed_at: string | null;
					completion_notes: string | null;
					created_at: string | null;
					description: string;
					estimated_cost: number | null;
					id: string;
					inspection_date: string | null;
					inspection_findings: string | null;
					inspection_room_id: string | null;
					inspector_id: string | null;
					owner_user_id: string;
					priority: string;
					requested_by: string | null;
					scheduled_date: string | null;
					status: string;
					tenant_id: string;
					title: string;
					unit_id: string;
					updated_at: string | null;
					vendor_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					actual_cost?: number | null;
					assigned_to?: string | null;
					completed_at?: string | null;
					completion_notes?: string | null;
					created_at?: string | null;
					description: string;
					estimated_cost?: number | null;
					id?: string;
					inspection_date?: string | null;
					inspection_findings?: string | null;
					inspection_room_id?: string | null;
					inspector_id?: string | null;
					owner_user_id: string;
					priority?: string;
					requested_by?: string | null;
					scheduled_date?: string | null;
					status?: string;
					tenant_id: string;
					title?: string;
					unit_id: string;
					updated_at?: string | null;
					vendor_id?: string | null;
				};
				Update: {
					actual_cost?: number | null;
					assigned_to?: string | null;
					completed_at?: string | null;
					completion_notes?: string | null;
					created_at?: string | null;
					description?: string;
					estimated_cost?: number | null;
					id?: string;
					inspection_date?: string | null;
					inspection_findings?: string | null;
					inspection_room_id?: string | null;
					inspector_id?: string | null;
					owner_user_id?: string;
					priority?: string;
					requested_by?: string | null;
					scheduled_date?: string | null;
					status?: string;
					tenant_id?: string;
					title?: string;
					unit_id?: string;
					updated_at?: string | null;
					vendor_id?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "maintenance_requests_assigned_to_fkey";
						columns: ["assigned_to"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_requests_inspection_room_id_fkey";
						columns: ["inspection_room_id"];
						isOneToOne: false;
						referencedRelation: "inspection_rooms";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_requests_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_requests_requested_by_fkey";
						columns: ["requested_by"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_requests_tenant_id_fkey";
						columns: ["tenant_id"];
						isOneToOne: false;
						referencedRelation: "tenants";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_requests_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "maintenance_requests_vendor_id_fkey";
						columns: ["vendor_id"];
						isOneToOne: false;
						referencedRelation: "vendors";
						referencedColumns: ["id"];
					},
				];
			};
			notification_logs: {
				Row: {
					attempt_count: number | null;
					created_at: string | null;
					delivery_channel: string | null;
					id: string;
					last_error: string | null;
					notification_id: string;
					sent_at: string | null;
					status: string;
					updated_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					attempt_count?: number | null;
					created_at?: string | null;
					delivery_channel?: string | null;
					id?: string;
					last_error?: string | null;
					notification_id: string;
					sent_at?: string | null;
					status?: string;
					updated_at?: string | null;
				};
				Update: {
					attempt_count?: number | null;
					created_at?: string | null;
					delivery_channel?: string | null;
					id?: string;
					last_error?: string | null;
					notification_id?: string;
					sent_at?: string | null;
					status?: string;
					updated_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "notification_logs_notification_id_fkey";
						columns: ["notification_id"];
						isOneToOne: false;
						referencedRelation: "notifications";
						referencedColumns: ["id"];
					},
				];
			};
			notification_settings: {
				Row: {
					created_at: string | null;
					email: boolean;
					general: boolean;
					id: string;
					in_app: boolean;
					key_dates: boolean;
					leases: boolean;
					maintenance: boolean;
					monthly_summary: boolean;
					push: boolean;
					rent_late: boolean;
					sms: boolean;
					updated_at: string | null;
					user_id: string;
					version: number;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					email?: boolean;
					general?: boolean;
					id?: string;
					in_app?: boolean;
					key_dates?: boolean;
					leases?: boolean;
					maintenance?: boolean;
					monthly_summary?: boolean;
					push?: boolean;
					rent_late?: boolean;
					sms?: boolean;
					updated_at?: string | null;
					user_id: string;
					version?: number;
				};
				Update: {
					created_at?: string | null;
					email?: boolean;
					general?: boolean;
					id?: string;
					in_app?: boolean;
					key_dates?: boolean;
					leases?: boolean;
					maintenance?: boolean;
					monthly_summary?: boolean;
					push?: boolean;
					rent_late?: boolean;
					sms?: boolean;
					updated_at?: string | null;
					user_id?: string;
					version?: number;
				};
				Relationships: [
					{
						foreignKeyName: "notification_settings_user_fk";
						columns: ["user_id"];
						isOneToOne: true;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			notifications: {
				Row: {
					action_url: string | null;
					created_at: string | null;
					entity_id: string | null;
					entity_type: string | null;
					group_entity_ids: string[] | null;
					id: string;
					is_read: boolean | null;
					message: string | null;
					notification_type: string;
					read_at: string | null;
					title: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					action_url?: string | null;
					created_at?: string | null;
					entity_id?: string | null;
					entity_type?: string | null;
					group_entity_ids?: string[] | null;
					id?: string;
					is_read?: boolean | null;
					message?: string | null;
					notification_type: string;
					read_at?: string | null;
					title: string;
					user_id: string;
				};
				Update: {
					action_url?: string | null;
					created_at?: string | null;
					entity_id?: string | null;
					entity_type?: string | null;
					group_entity_ids?: string[] | null;
					id?: string;
					is_read?: boolean | null;
					message?: string | null;
					notification_type?: string;
					read_at?: string | null;
					title?: string;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "notifications_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			notifications_archive: {
				Row: {
					action_url: string | null;
					created_at: string | null;
					entity_id: string | null;
					entity_type: string | null;
					group_entity_ids: string[] | null;
					id: string;
					is_read: boolean | null;
					message: string | null;
					notification_type: string;
					read_at: string | null;
					title: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					action_url?: string | null;
					created_at?: string | null;
					entity_id?: string | null;
					entity_type?: string | null;
					group_entity_ids?: string[] | null;
					id?: string;
					is_read?: boolean | null;
					message?: string | null;
					notification_type: string;
					read_at?: string | null;
					title: string;
					user_id: string;
				};
				Update: {
					action_url?: string | null;
					created_at?: string | null;
					entity_id?: string | null;
					entity_type?: string | null;
					group_entity_ids?: string[] | null;
					id?: string;
					is_read?: boolean | null;
					message?: string | null;
					notification_type?: string;
					read_at?: string | null;
					title?: string;
					user_id?: string;
				};
				Relationships: [];
			};
			onboarding_funnel_events: {
				Row: {
					completed_at: string;
					id: string;
					metadata: NonNullable<Json>;
					owner_user_id: string;
					recorded_at: string;
					step_name: string;
				};
				ComputedFields: never;
				Insert: {
					completed_at: string;
					id?: string;
					metadata?: NonNullable<Json>;
					owner_user_id: string;
					recorded_at?: string;
					step_name: string;
				};
				Update: {
					completed_at?: string;
					id?: string;
					metadata?: NonNullable<Json>;
					owner_user_id?: string;
					recorded_at?: string;
					step_name?: string;
				};
				Relationships: [
					{
						foreignKeyName: "onboarding_funnel_events_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			owner_digests: {
				Row: {
					claimed_at: string;
					created_at: string;
					finished_at: string | null;
					id: string;
					month: string;
					owner_user_id: string;
					resend_message_id: string | null;
					status: string;
				};
				ComputedFields: never;
				Insert: {
					claimed_at?: string;
					created_at?: string;
					finished_at?: string | null;
					id?: string;
					month: string;
					owner_user_id: string;
					resend_message_id?: string | null;
					status?: string;
				};
				Update: {
					claimed_at?: string;
					created_at?: string;
					finished_at?: string | null;
					id?: string;
					month?: string;
					owner_user_id?: string;
					resend_message_id?: string | null;
					status?: string;
				};
				Relationships: [
					{
						foreignKeyName: "owner_digests_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			owner_feedback: {
				Row: {
					created_at: string;
					disliked: string | null;
					id: string;
					liked: string | null;
					owner_user_id: string;
					rating: number | null;
					wanted: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					disliked?: string | null;
					id?: string;
					liked?: string | null;
					owner_user_id: string;
					rating?: number | null;
					wanted?: string | null;
				};
				Update: {
					created_at?: string;
					disliked?: string | null;
					id?: string;
					liked?: string | null;
					owner_user_id?: string;
					rating?: number | null;
					wanted?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "owner_feedback_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			processed_internal_events: {
				Row: {
					created_at: string;
					event_name: string;
					id: string;
					idempotency_key: string;
					payload_hash: string;
					processed_at: string | null;
					status: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					event_name: string;
					id?: string;
					idempotency_key: string;
					payload_hash: string;
					processed_at?: string | null;
					status?: string | null;
				};
				Update: {
					created_at?: string;
					event_name?: string;
					id?: string;
					idempotency_key?: string;
					payload_hash?: string;
					processed_at?: string | null;
					status?: string | null;
				};
				Relationships: [];
			};
			properties: {
				Row: {
					acquisition_cost: number | null;
					acquisition_date: string | null;
					address_line1: string;
					address_line2: string | null;
					city: string;
					country: string;
					created_at: string | null;
					date_sold: string | null;
					id: string;
					name: string;
					owner_user_id: string;
					postal_code: string;
					property_type: string;
					sale_price: number | null;
					search_vector: unknown;
					state: string;
					status: string;
					updated_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					acquisition_cost?: number | null;
					acquisition_date?: string | null;
					address_line1: string;
					address_line2?: string | null;
					city: string;
					country?: string;
					created_at?: string | null;
					date_sold?: string | null;
					id?: string;
					name: string;
					owner_user_id: string;
					postal_code: string;
					property_type: string;
					sale_price?: number | null;
					search_vector?: unknown;
					state: string;
					status?: string;
					updated_at?: string | null;
				};
				Update: {
					acquisition_cost?: number | null;
					acquisition_date?: string | null;
					address_line1?: string;
					address_line2?: string | null;
					city?: string;
					country?: string;
					created_at?: string | null;
					date_sold?: string | null;
					id?: string;
					name?: string;
					owner_user_id?: string;
					postal_code?: string;
					property_type?: string;
					sale_price?: number | null;
					search_vector?: unknown;
					state?: string;
					status?: string;
					updated_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "properties_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			property_images: {
				Row: {
					created_at: string | null;
					display_order: number | null;
					id: string;
					image_url: string;
					property_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					display_order?: number | null;
					id?: string;
					image_url: string;
					property_id: string;
				};
				Update: {
					created_at?: string | null;
					display_order?: number | null;
					id?: string;
					image_url?: string;
					property_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "property_images_property_id_fkey";
						columns: ["property_id"];
						isOneToOne: false;
						referencedRelation: "properties";
						referencedColumns: ["id"];
					},
				];
			};
			property_key_date_reminders: {
				Row: {
					attempt_count: number;
					claimed_at: string | null;
					created_at: string;
					days_before: number;
					delivered_at: string | null;
					delivery_status: string;
					due_date: string;
					id: string;
					key_date_id: string;
					resend_message_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					attempt_count?: number;
					claimed_at?: string | null;
					created_at?: string;
					days_before: number;
					delivered_at?: string | null;
					delivery_status?: string;
					due_date: string;
					id?: string;
					key_date_id: string;
					resend_message_id?: string | null;
				};
				Update: {
					attempt_count?: number;
					claimed_at?: string | null;
					created_at?: string;
					days_before?: number;
					delivered_at?: string | null;
					delivery_status?: string;
					due_date?: string;
					id?: string;
					key_date_id?: string;
					resend_message_id?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "property_key_date_reminders_key_date_id_fkey";
						columns: ["key_date_id"];
						isOneToOne: false;
						referencedRelation: "property_key_dates";
						referencedColumns: ["id"];
					},
				];
			};
			property_key_dates: {
				Row: {
					anchor_day: number;
					completed_on: string | null;
					created_at: string;
					document_id: string | null;
					due_date: string;
					id: string;
					kind: string;
					label: string | null;
					last_completed_on: string | null;
					notes: string | null;
					owner_user_id: string;
					property_id: string;
					repeat_months: number | null;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					anchor_day: number;
					completed_on?: string | null;
					created_at?: string;
					document_id?: string | null;
					due_date: string;
					id?: string;
					kind: string;
					label?: string | null;
					last_completed_on?: string | null;
					notes?: string | null;
					owner_user_id: string;
					property_id: string;
					repeat_months?: number | null;
					updated_at?: string;
				};
				Update: {
					anchor_day?: number;
					completed_on?: string | null;
					created_at?: string;
					document_id?: string | null;
					due_date?: string;
					id?: string;
					kind?: string;
					label?: string | null;
					last_completed_on?: string | null;
					notes?: string | null;
					owner_user_id?: string;
					property_id?: string;
					repeat_months?: number | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "property_key_dates_document_id_fkey";
						columns: ["document_id"];
						isOneToOne: false;
						referencedRelation: "documents";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "property_key_dates_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "property_key_dates_property_id_fkey";
						columns: ["property_id"];
						isOneToOne: false;
						referencedRelation: "properties";
						referencedColumns: ["id"];
					},
				];
			};
			rate_limit_counters: {
				Row: {
					bucket_key: string;
					expires_at: string;
					request_count: number;
					window_index: number;
				};
				ComputedFields: never;
				Insert: {
					bucket_key: string;
					expires_at: string;
					request_count: number;
					window_index: number;
				};
				Update: {
					bucket_key?: string;
					expires_at?: string;
					request_count?: number;
					window_index?: number;
				};
				Relationships: [];
			};
			rent_charges: {
				Row: {
					amount: number;
					created_at: string;
					description: string | null;
					due_date: string | null;
					id: string;
					lease_id: string;
					owner_user_id: string;
					period_start: string | null;
					reverses_id: string | null;
					type: string;
				};
				ComputedFields: never;
				Insert: {
					amount: number;
					created_at?: string;
					description?: string | null;
					due_date?: string | null;
					id?: string;
					lease_id: string;
					owner_user_id: string;
					period_start?: string | null;
					reverses_id?: string | null;
					type: string;
				};
				Update: {
					amount?: number;
					created_at?: string;
					description?: string | null;
					due_date?: string | null;
					id?: string;
					lease_id?: string;
					owner_user_id?: string;
					period_start?: string | null;
					reverses_id?: string | null;
					type?: string;
				};
				Relationships: [
					{
						foreignKeyName: "rent_charges_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_charges_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_charges_reverses_id_fkey";
						columns: ["reverses_id"];
						isOneToOne: false;
						referencedRelation: "rent_charges";
						referencedColumns: ["id"];
					},
				];
			};
			rent_late_alerts: {
				Row: {
					attempt_count: number;
					charge_id: string;
					claimed_at: string | null;
					created_at: string;
					delivery_status: string;
					emailed_at: string | null;
					late_on: string;
					lease_id: string;
					notified_at: string | null;
					owner_user_id: string;
					resend_message_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					attempt_count?: number;
					charge_id: string;
					claimed_at?: string | null;
					created_at?: string;
					delivery_status?: string;
					emailed_at?: string | null;
					late_on: string;
					lease_id: string;
					notified_at?: string | null;
					owner_user_id: string;
					resend_message_id?: string | null;
				};
				Update: {
					attempt_count?: number;
					charge_id?: string;
					claimed_at?: string | null;
					created_at?: string;
					delivery_status?: string;
					emailed_at?: string | null;
					late_on?: string;
					lease_id?: string;
					notified_at?: string | null;
					owner_user_id?: string;
					resend_message_id?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "rent_late_alerts_charge_id_fkey";
						columns: ["charge_id"];
						isOneToOne: true;
						referencedRelation: "rent_charges";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_late_alerts_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_late_alerts_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			rent_receipts: {
				Row: {
					amount: number;
					charge_id: string;
					created_at: string;
					description: string | null;
					id: string;
					lease_id: string;
					method: string | null;
					owner_user_id: string;
					received_date: string;
					reverses_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					amount: number;
					charge_id: string;
					created_at?: string;
					description?: string | null;
					id?: string;
					lease_id: string;
					method?: string | null;
					owner_user_id: string;
					received_date: string;
					reverses_id?: string | null;
				};
				Update: {
					amount?: number;
					charge_id?: string;
					created_at?: string;
					description?: string | null;
					id?: string;
					lease_id?: string;
					method?: string | null;
					owner_user_id?: string;
					received_date?: string;
					reverses_id?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "rent_receipts_charge_id_fkey";
						columns: ["charge_id"];
						isOneToOne: false;
						referencedRelation: "rent_charges";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_receipts_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_receipts_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rent_receipts_reverses_id_fkey";
						columns: ["reverses_id"];
						isOneToOne: false;
						referencedRelation: "rent_receipts";
						referencedColumns: ["id"];
					},
				];
			};
			rental_application_links: {
				Row: {
					created_at: string;
					created_by: string;
					expires_at: string;
					id: string;
					owner_user_id: string;
					raw_token: string;
					revoked_at: string | null;
					submission_count: number;
					token_hash: string;
					unit_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					created_by: string;
					expires_at: string;
					id?: string;
					owner_user_id: string;
					raw_token: string;
					revoked_at?: string | null;
					submission_count?: number;
					token_hash: string;
					unit_id: string;
				};
				Update: {
					created_at?: string;
					created_by?: string;
					expires_at?: string;
					id?: string;
					owner_user_id?: string;
					raw_token?: string;
					revoked_at?: string | null;
					submission_count?: number;
					token_hash?: string;
					unit_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "rental_application_links_created_by_fkey";
						columns: ["created_by"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rental_application_links_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rental_application_links_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
				];
			};
			rental_applications: {
				Row: {
					anonymized_at: string | null;
					applicant_email: string;
					applicant_first_name: string;
					applicant_last_name: string;
					applicant_phone: string | null;
					certified_at: string;
					converted_at: string | null;
					converted_tenant_id: string | null;
					created_at: string;
					current_city: string | null;
					current_landlord_name: string | null;
					current_landlord_phone: string | null;
					current_postal_code: string | null;
					current_state: string | null;
					current_street: string | null;
					decided_at: string | null;
					desired_move_in_date: string | null;
					disposition_reason: string | null;
					employer_months: number | null;
					employer_name: string | null;
					employer_role: string | null;
					gross_monthly_income: number | null;
					id: string;
					link_id: string | null;
					occupant_count: number;
					other_income_amount: number | null;
					other_income_source: string | null;
					owner_notes: string | null;
					owner_user_id: string;
					pet_details: string | null;
					property_label: string;
					reason_for_moving: string | null;
					reference_1_name: string | null;
					reference_1_phone: string | null;
					reference_1_relationship: string | null;
					reference_2_name: string | null;
					reference_2_phone: string | null;
					reference_2_relationship: string | null;
					status: string;
					submission_id: string;
					submitted_ip: string | null;
					submitted_user_agent: string | null;
					unit_id: string | null;
					unit_label: string | null;
					updated_at: string;
					vehicle_details: string | null;
				};
				ComputedFields: never;
				Insert: {
					anonymized_at?: string | null;
					applicant_email: string;
					applicant_first_name: string;
					applicant_last_name: string;
					applicant_phone?: string | null;
					certified_at: string;
					converted_at?: string | null;
					converted_tenant_id?: string | null;
					created_at?: string;
					current_city?: string | null;
					current_landlord_name?: string | null;
					current_landlord_phone?: string | null;
					current_postal_code?: string | null;
					current_state?: string | null;
					current_street?: string | null;
					decided_at?: string | null;
					desired_move_in_date?: string | null;
					disposition_reason?: string | null;
					employer_months?: number | null;
					employer_name?: string | null;
					employer_role?: string | null;
					gross_monthly_income?: number | null;
					id?: string;
					link_id?: string | null;
					occupant_count: number;
					other_income_amount?: number | null;
					other_income_source?: string | null;
					owner_notes?: string | null;
					owner_user_id: string;
					pet_details?: string | null;
					property_label: string;
					reason_for_moving?: string | null;
					reference_1_name?: string | null;
					reference_1_phone?: string | null;
					reference_1_relationship?: string | null;
					reference_2_name?: string | null;
					reference_2_phone?: string | null;
					reference_2_relationship?: string | null;
					status?: string;
					submission_id: string;
					submitted_ip?: string | null;
					submitted_user_agent?: string | null;
					unit_id?: string | null;
					unit_label?: string | null;
					updated_at?: string;
					vehicle_details?: string | null;
				};
				Update: {
					anonymized_at?: string | null;
					applicant_email?: string;
					applicant_first_name?: string;
					applicant_last_name?: string;
					applicant_phone?: string | null;
					certified_at?: string;
					converted_at?: string | null;
					converted_tenant_id?: string | null;
					created_at?: string;
					current_city?: string | null;
					current_landlord_name?: string | null;
					current_landlord_phone?: string | null;
					current_postal_code?: string | null;
					current_state?: string | null;
					current_street?: string | null;
					decided_at?: string | null;
					desired_move_in_date?: string | null;
					disposition_reason?: string | null;
					employer_months?: number | null;
					employer_name?: string | null;
					employer_role?: string | null;
					gross_monthly_income?: number | null;
					id?: string;
					link_id?: string | null;
					occupant_count?: number;
					other_income_amount?: number | null;
					other_income_source?: string | null;
					owner_notes?: string | null;
					owner_user_id?: string;
					pet_details?: string | null;
					property_label?: string;
					reason_for_moving?: string | null;
					reference_1_name?: string | null;
					reference_1_phone?: string | null;
					reference_1_relationship?: string | null;
					reference_2_name?: string | null;
					reference_2_phone?: string | null;
					reference_2_relationship?: string | null;
					status?: string;
					submission_id?: string;
					submitted_ip?: string | null;
					submitted_user_agent?: string | null;
					unit_id?: string | null;
					unit_label?: string | null;
					updated_at?: string;
					vehicle_details?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "rental_applications_converted_tenant_id_fkey";
						columns: ["converted_tenant_id"];
						isOneToOne: false;
						referencedRelation: "tenants";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rental_applications_link_id_fkey";
						columns: ["link_id"];
						isOneToOne: false;
						referencedRelation: "rental_application_links";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rental_applications_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "rental_applications_unit_id_fkey";
						columns: ["unit_id"];
						isOneToOne: false;
						referencedRelation: "units";
						referencedColumns: ["id"];
					},
				];
			};
			report_runs: {
				Row: {
					completed_at: string | null;
					created_at: string | null;
					error_message: string | null;
					execution_status: string;
					execution_time_ms: number | null;
					file_path: string | null;
					file_size: number | null;
					id: string;
					report_id: string;
					started_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					completed_at?: string | null;
					created_at?: string | null;
					error_message?: string | null;
					execution_status: string;
					execution_time_ms?: number | null;
					file_path?: string | null;
					file_size?: number | null;
					id?: string;
					report_id: string;
					started_at?: string | null;
				};
				Update: {
					completed_at?: string | null;
					created_at?: string | null;
					error_message?: string | null;
					execution_status?: string;
					execution_time_ms?: number | null;
					file_path?: string | null;
					file_size?: number | null;
					id?: string;
					report_id?: string;
					started_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "report_runs_report_id_fkey";
						columns: ["report_id"];
						isOneToOne: false;
						referencedRelation: "reports";
						referencedColumns: ["id"];
					},
				];
			};
			reports: {
				Row: {
					created_at: string | null;
					description: string | null;
					id: string;
					is_active: boolean | null;
					next_run_at: string | null;
					owner_user_id: string;
					report_type: string;
					schedule_cron: string | null;
					title: string;
					updated_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					description?: string | null;
					id?: string;
					is_active?: boolean | null;
					next_run_at?: string | null;
					owner_user_id: string;
					report_type: string;
					schedule_cron?: string | null;
					title: string;
					updated_at?: string | null;
				};
				Update: {
					created_at?: string | null;
					description?: string | null;
					id?: string;
					is_active?: boolean | null;
					next_run_at?: string | null;
					owner_user_id?: string;
					report_type?: string;
					schedule_cron?: string | null;
					title?: string;
					updated_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "reports_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			security_audit_log: {
				Row: {
					created_at: string | null;
					details: Json | null;
					entity_id: string | null;
					entity_type: string | null;
					event_type: string;
					id: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					details?: Json | null;
					entity_id?: string | null;
					entity_type?: string | null;
					event_type: string;
					id?: string;
					user_id: string;
				};
				Update: {
					created_at?: string | null;
					details?: Json | null;
					entity_id?: string | null;
					entity_type?: string | null;
					event_type?: string;
					id?: string;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "security_audit_log_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			security_events: {
				Row: {
					created_at: string;
					event_type: string;
					id: string;
					ip_address: unknown;
					message: string;
					metadata: Json | null;
					request_id: string | null;
					resource_id: string | null;
					resource_type: string | null;
					severity: string;
					tags: string[] | null;
					user_agent: string | null;
					user_email: string | null;
					user_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					event_type: string;
					id?: string;
					ip_address?: unknown;
					message: string;
					metadata?: Json | null;
					request_id?: string | null;
					resource_id?: string | null;
					resource_type?: string | null;
					severity?: string;
					tags?: string[] | null;
					user_agent?: string | null;
					user_email?: string | null;
					user_id?: string | null;
				};
				Update: {
					created_at?: string;
					event_type?: string;
					id?: string;
					ip_address?: unknown;
					message?: string;
					metadata?: Json | null;
					request_id?: string | null;
					resource_id?: string | null;
					resource_type?: string | null;
					severity?: string;
					tags?: string[] | null;
					user_agent?: string | null;
					user_email?: string | null;
					user_id?: string | null;
				};
				Relationships: [];
			};
			security_events_archive: {
				Row: {
					created_at: string;
					event_type: string;
					id: string;
					ip_address: unknown;
					message: string;
					metadata: Json | null;
					request_id: string | null;
					resource_id: string | null;
					resource_type: string | null;
					severity: string;
					tags: string[] | null;
					user_agent: string | null;
					user_email: string | null;
					user_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					event_type: string;
					id?: string;
					ip_address?: unknown;
					message: string;
					metadata?: Json | null;
					request_id?: string | null;
					resource_id?: string | null;
					resource_type?: string | null;
					severity?: string;
					tags?: string[] | null;
					user_agent?: string | null;
					user_email?: string | null;
					user_id?: string | null;
				};
				Update: {
					created_at?: string;
					event_type?: string;
					id?: string;
					ip_address?: unknown;
					message?: string;
					metadata?: Json | null;
					request_id?: string | null;
					resource_id?: string | null;
					resource_type?: string | null;
					severity?: string;
					tags?: string[] | null;
					user_agent?: string | null;
					user_email?: string | null;
					user_id?: string | null;
				};
				Relationships: [];
			};
			signup_attribution: {
				Row: {
					created_at: string;
					first_fbclid: string | null;
					first_landing_path: string | null;
					first_referrer_host: string | null;
					first_touch_at: string | null;
					first_utm_campaign: string | null;
					first_utm_content: string | null;
					first_utm_medium: string | null;
					first_utm_source: string | null;
					first_utm_term: string | null;
					last_fbclid: string | null;
					last_landing_path: string | null;
					last_referrer_host: string | null;
					last_touch_at: string | null;
					last_utm_campaign: string | null;
					last_utm_content: string | null;
					last_utm_medium: string | null;
					last_utm_source: string | null;
					last_utm_term: string | null;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					first_fbclid?: string | null;
					first_landing_path?: string | null;
					first_referrer_host?: string | null;
					first_touch_at?: string | null;
					first_utm_campaign?: string | null;
					first_utm_content?: string | null;
					first_utm_medium?: string | null;
					first_utm_source?: string | null;
					first_utm_term?: string | null;
					last_fbclid?: string | null;
					last_landing_path?: string | null;
					last_referrer_host?: string | null;
					last_touch_at?: string | null;
					last_utm_campaign?: string | null;
					last_utm_content?: string | null;
					last_utm_medium?: string | null;
					last_utm_source?: string | null;
					last_utm_term?: string | null;
					user_id: string;
				};
				Update: {
					created_at?: string;
					first_fbclid?: string | null;
					first_landing_path?: string | null;
					first_referrer_host?: string | null;
					first_touch_at?: string | null;
					first_utm_campaign?: string | null;
					first_utm_content?: string | null;
					first_utm_medium?: string | null;
					first_utm_source?: string | null;
					first_utm_term?: string | null;
					last_fbclid?: string | null;
					last_landing_path?: string | null;
					last_referrer_host?: string | null;
					last_touch_at?: string | null;
					last_utm_campaign?: string | null;
					last_utm_content?: string | null;
					last_utm_medium?: string | null;
					last_utm_source?: string | null;
					last_utm_term?: string | null;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "signup_attribution_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: true;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			storage_object_deletions: {
				Row: {
					attempts: number;
					bucket_id: string;
					enqueued_at: string;
					id: number;
					last_attempt_at: string | null;
					last_error: string | null;
					object_owner: string | null;
					object_path: string;
					parked_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					attempts?: number;
					bucket_id: string;
					enqueued_at?: string;
					id?: never;
					last_attempt_at?: string | null;
					last_error?: string | null;
					object_owner?: string | null;
					object_path: string;
					parked_at?: string | null;
				};
				Update: {
					attempts?: number;
					bucket_id?: string;
					enqueued_at?: string;
					id?: never;
					last_attempt_at?: string | null;
					last_error?: string | null;
					object_owner?: string | null;
					object_path?: string;
					parked_at?: string | null;
				};
				Relationships: [];
			};
			stripe_webhook_events: {
				Row: {
					data: Json | null;
					error_message: string | null;
					event_type: string;
					id: string;
					livemode: boolean | null;
					processed_at: string;
					status: string | null;
				};
				ComputedFields: never;
				Insert: {
					data?: Json | null;
					error_message?: string | null;
					event_type: string;
					id: string;
					livemode?: boolean | null;
					processed_at?: string;
					status?: string | null;
				};
				Update: {
					data?: Json | null;
					error_message?: string | null;
					event_type?: string;
					id?: string;
					livemode?: boolean | null;
					processed_at?: string;
					status?: string | null;
				};
				Relationships: [];
			};
			stripe_webhook_events_archive: {
				Row: {
					data: Json | null;
					error_message: string | null;
					event_type: string;
					id: string;
					livemode: boolean | null;
					processed_at: string;
					status: string | null;
				};
				ComputedFields: never;
				Insert: {
					data?: Json | null;
					error_message?: string | null;
					event_type: string;
					id: string;
					livemode?: boolean | null;
					processed_at?: string;
					status?: string | null;
				};
				Update: {
					data?: Json | null;
					error_message?: string | null;
					event_type?: string;
					id?: string;
					livemode?: boolean | null;
					processed_at?: string;
					status?: string | null;
				};
				Relationships: [];
			};
			subscription_payments: {
				Row: {
					amount: number;
					created_at: string;
					paid_at: string;
					stripe_invoice_id: string;
					tax_amount: number;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					amount: number;
					created_at?: string;
					paid_at: string;
					stripe_invoice_id: string;
					tax_amount?: number;
					user_id: string;
				};
				Update: {
					amount?: number;
					created_at?: string;
					paid_at?: string;
					stripe_invoice_id?: string;
					tax_amount?: number;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "subscription_payments_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			tenant_communications: {
				Row: {
					body: string;
					channel: string;
					created_at: string;
					email_status: string | null;
					id: string;
					occurred_at: string;
					owner_user_id: string;
					resend_message_id: string | null;
					sent_to: string | null;
					subject: string | null;
					tenant_id: string;
				};
				ComputedFields: never;
				Insert: {
					body: string;
					channel: string;
					created_at?: string;
					email_status?: string | null;
					id?: string;
					occurred_at?: string;
					owner_user_id: string;
					resend_message_id?: string | null;
					sent_to?: string | null;
					subject?: string | null;
					tenant_id: string;
				};
				Update: {
					body?: string;
					channel?: string;
					created_at?: string;
					email_status?: string | null;
					id?: string;
					occurred_at?: string;
					owner_user_id?: string;
					resend_message_id?: string | null;
					sent_to?: string | null;
					subject?: string | null;
					tenant_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "tenant_communications_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "tenant_communications_tenant_id_fkey";
						columns: ["tenant_id"];
						isOneToOne: false;
						referencedRelation: "tenants";
						referencedColumns: ["id"];
					},
				];
			};
			tenant_notices: {
				Row: {
					created_at: string;
					document_id: string | null;
					email_status: string;
					emailed_at: string | null;
					id: string;
					kind: string;
					lease_id: string;
					owner_user_id: string;
					period_month: string;
					resend_message_id: string | null;
					tenant_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					document_id?: string | null;
					email_status?: string;
					emailed_at?: string | null;
					id?: string;
					kind: string;
					lease_id: string;
					owner_user_id: string;
					period_month: string;
					resend_message_id?: string | null;
					tenant_id: string;
				};
				Update: {
					created_at?: string;
					document_id?: string | null;
					email_status?: string;
					emailed_at?: string | null;
					id?: string;
					kind?: string;
					lease_id?: string;
					owner_user_id?: string;
					period_month?: string;
					resend_message_id?: string | null;
					tenant_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "tenant_notices_document_id_fkey";
						columns: ["document_id"];
						isOneToOne: false;
						referencedRelation: "documents";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "tenant_notices_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: false;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "tenant_notices_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "tenant_notices_tenant_id_fkey";
						columns: ["tenant_id"];
						isOneToOne: false;
						referencedRelation: "tenants";
						referencedColumns: ["id"];
					},
				];
			};
			tenants: {
				Row: {
					created_at: string | null;
					date_of_birth: string | null;
					email: string | null;
					emergency_contact_name: string | null;
					emergency_contact_phone: string | null;
					emergency_contact_relationship: string | null;
					first_name: string | null;
					id: string;
					identity_verified: boolean | null;
					last_name: string | null;
					move_out_date: string | null;
					move_out_reason: string | null;
					name: string | null;
					owner_user_id: string | null;
					phone: string | null;
					ssn_last_four: string | null;
					status: string;
					updated_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					date_of_birth?: string | null;
					email?: string | null;
					emergency_contact_name?: string | null;
					emergency_contact_phone?: string | null;
					emergency_contact_relationship?: string | null;
					first_name?: string | null;
					id?: string;
					identity_verified?: boolean | null;
					last_name?: string | null;
					move_out_date?: string | null;
					move_out_reason?: string | null;
					name?: string | null;
					owner_user_id?: string | null;
					phone?: string | null;
					ssn_last_four?: string | null;
					status?: string;
					updated_at?: string | null;
				};
				Update: {
					created_at?: string | null;
					date_of_birth?: string | null;
					email?: string | null;
					emergency_contact_name?: string | null;
					emergency_contact_phone?: string | null;
					emergency_contact_relationship?: string | null;
					first_name?: string | null;
					id?: string;
					identity_verified?: boolean | null;
					last_name?: string | null;
					move_out_date?: string | null;
					move_out_reason?: string | null;
					name?: string | null;
					owner_user_id?: string | null;
					phone?: string | null;
					ssn_last_four?: string | null;
					status?: string;
					updated_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "tenants_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			trial_lifecycle_emails: {
				Row: {
					created_at: string;
					id: string;
					kind: string;
					owner_user_id: string;
					resend_message_id: string | null;
					sent_at: string | null;
					status: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					id?: string;
					kind: string;
					owner_user_id: string;
					resend_message_id?: string | null;
					sent_at?: string | null;
					status?: string;
				};
				Update: {
					created_at?: string;
					id?: string;
					kind?: string;
					owner_user_id?: string;
					resend_message_id?: string | null;
					sent_at?: string | null;
					status?: string;
				};
				Relationships: [
					{
						foreignKeyName: "trial_lifecycle_emails_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			unit_turnovers: {
				Row: {
					lease_id: string;
					owner_user_id: string;
					ready_at: string | null;
					started_at: string;
				};
				ComputedFields: never;
				Insert: {
					lease_id: string;
					owner_user_id: string;
					ready_at?: string | null;
					started_at?: string;
				};
				Update: {
					lease_id?: string;
					owner_user_id?: string;
					ready_at?: string | null;
					started_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "unit_turnovers_lease_id_fkey";
						columns: ["lease_id"];
						isOneToOne: true;
						referencedRelation: "leases";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "unit_turnovers_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			units: {
				Row: {
					bathrooms: number | null;
					bedrooms: number | null;
					created_at: string | null;
					id: string;
					owner_user_id: string;
					property_id: string;
					rent_amount: number;
					rent_currency: string;
					rent_period: string;
					square_feet: number | null;
					status: string;
					unit_number: string | null;
					updated_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					bathrooms?: number | null;
					bedrooms?: number | null;
					created_at?: string | null;
					id?: string;
					owner_user_id: string;
					property_id: string;
					rent_amount: number;
					rent_currency?: string;
					rent_period?: string;
					square_feet?: number | null;
					status?: string;
					unit_number?: string | null;
					updated_at?: string | null;
				};
				Update: {
					bathrooms?: number | null;
					bedrooms?: number | null;
					created_at?: string | null;
					id?: string;
					owner_user_id?: string;
					property_id?: string;
					rent_amount?: number;
					rent_currency?: string;
					rent_period?: string;
					square_feet?: number | null;
					status?: string;
					unit_number?: string | null;
					updated_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: "units_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
					{
						foreignKeyName: "units_property_id_fkey";
						columns: ["property_id"];
						isOneToOne: false;
						referencedRelation: "properties";
						referencedColumns: ["id"];
					},
				];
			};
			user_access_log: {
				Row: {
					accessed_at: string | null;
					endpoint: string | null;
					id: string;
					ip_address: string | null;
					method: string | null;
					status_code: number | null;
					user_agent: string | null;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					accessed_at?: string | null;
					endpoint?: string | null;
					id?: string;
					ip_address?: string | null;
					method?: string | null;
					status_code?: number | null;
					user_agent?: string | null;
					user_id: string;
				};
				Update: {
					accessed_at?: string | null;
					endpoint?: string | null;
					id?: string;
					ip_address?: string | null;
					method?: string | null;
					status_code?: number | null;
					user_agent?: string | null;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "user_access_log_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			user_errors: {
				Row: {
					context: Json | null;
					created_at: string | null;
					error_code: string | null;
					error_message: string;
					error_stack: string | null;
					error_type: string;
					id: string;
					ip_address: unknown;
					resolution_notes: string | null;
					resolved_at: string | null;
					user_agent: string | null;
					user_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					context?: Json | null;
					created_at?: string | null;
					error_code?: string | null;
					error_message: string;
					error_stack?: string | null;
					error_type: string;
					id?: string;
					ip_address?: unknown;
					resolution_notes?: string | null;
					resolved_at?: string | null;
					user_agent?: string | null;
					user_id?: string | null;
				};
				Update: {
					context?: Json | null;
					created_at?: string | null;
					error_code?: string | null;
					error_message?: string;
					error_stack?: string | null;
					error_type?: string;
					id?: string;
					ip_address?: unknown;
					resolution_notes?: string | null;
					resolved_at?: string | null;
					user_agent?: string | null;
					user_id?: string | null;
				};
				Relationships: [];
			};
			user_errors_archive: {
				Row: {
					context: Json | null;
					created_at: string | null;
					error_code: string | null;
					error_message: string;
					error_stack: string | null;
					error_type: string;
					id: string;
					ip_address: unknown;
					resolution_notes: string | null;
					resolved_at: string | null;
					user_agent: string | null;
					user_id: string | null;
				};
				ComputedFields: never;
				Insert: {
					context?: Json | null;
					created_at?: string | null;
					error_code?: string | null;
					error_message: string;
					error_stack?: string | null;
					error_type: string;
					id?: string;
					ip_address?: unknown;
					resolution_notes?: string | null;
					resolved_at?: string | null;
					user_agent?: string | null;
					user_id?: string | null;
				};
				Update: {
					context?: Json | null;
					created_at?: string | null;
					error_code?: string | null;
					error_message?: string;
					error_stack?: string | null;
					error_type?: string;
					id?: string;
					ip_address?: unknown;
					resolution_notes?: string | null;
					resolved_at?: string | null;
					user_agent?: string | null;
					user_id?: string | null;
				};
				Relationships: [];
			};
			user_feature_access: {
				Row: {
					access_level: string | null;
					created_at: string | null;
					feature_name: string;
					granted_at: string | null;
					id: string;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					access_level?: string | null;
					created_at?: string | null;
					feature_name: string;
					granted_at?: string | null;
					id?: string;
					user_id: string;
				};
				Update: {
					access_level?: string | null;
					created_at?: string | null;
					feature_name?: string;
					granted_at?: string | null;
					id?: string;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "user_feature_access_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			user_preferences: {
				Row: {
					created_at: string | null;
					id: string;
					language: string | null;
					notifications_enabled: boolean | null;
					theme: string | null;
					timezone: string | null;
					updated_at: string | null;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					id?: string;
					language?: string | null;
					notifications_enabled?: boolean | null;
					theme?: string | null;
					timezone?: string | null;
					updated_at?: string | null;
					user_id: string;
				};
				Update: {
					created_at?: string | null;
					id?: string;
					language?: string | null;
					notifications_enabled?: boolean | null;
					theme?: string | null;
					timezone?: string | null;
					updated_at?: string | null;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "user_preferences_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: true;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			user_tour_progress: {
				Row: {
					completed_at: string | null;
					created_at: string | null;
					current_step: number | null;
					id: string;
					last_seen_at: string | null;
					skipped_at: string | null;
					status: string;
					tour_key: string;
					updated_at: string | null;
					user_id: string;
				};
				ComputedFields: never;
				Insert: {
					completed_at?: string | null;
					created_at?: string | null;
					current_step?: number | null;
					id?: string;
					last_seen_at?: string | null;
					skipped_at?: string | null;
					status?: string;
					tour_key: string;
					updated_at?: string | null;
					user_id: string;
				};
				Update: {
					completed_at?: string | null;
					created_at?: string | null;
					current_step?: number | null;
					id?: string;
					last_seen_at?: string | null;
					skipped_at?: string | null;
					status?: string;
					tour_key?: string;
					updated_at?: string | null;
					user_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "user_tour_progress_user_id_fkey";
						columns: ["user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			users: {
				Row: {
					anonymized_at: string | null;
					avatar_url: string | null;
					created_at: string | null;
					deletion_requested_at: string | null;
					email: string;
					emergency_contact_name: string | null;
					emergency_contact_phone: string | null;
					emergency_contact_relationship: string | null;
					first_name: string | null;
					full_name: string;
					id: string;
					identity_verification_data: Json | null;
					identity_verification_error: string | null;
					identity_verification_session_id: string | null;
					identity_verification_status: string | null;
					identity_verified_at: string | null;
					is_admin: boolean;
					last_name: string | null;
					onboarding_completed_at: string | null;
					onboarding_status: string | null;
					phone: string | null;
					status: string;
					storage_grandfathered_at: string | null;
					stripe_customer_id: string | null;
					subscription_cancel_at_period_end: boolean | null;
					subscription_current_period_end: string | null;
					subscription_id: string | null;
					subscription_plan: string | null;
					subscription_source: string | null;
					subscription_status: string | null;
					subscription_updated_at: string | null;
					trial_ends_at: string | null;
					updated_at: string | null;
				};
				ComputedFields: never;
				Insert: {
					anonymized_at?: string | null;
					avatar_url?: string | null;
					created_at?: string | null;
					deletion_requested_at?: string | null;
					email: string;
					emergency_contact_name?: string | null;
					emergency_contact_phone?: string | null;
					emergency_contact_relationship?: string | null;
					first_name?: string | null;
					full_name: string;
					id?: string;
					identity_verification_data?: Json | null;
					identity_verification_error?: string | null;
					identity_verification_session_id?: string | null;
					identity_verification_status?: string | null;
					identity_verified_at?: string | null;
					is_admin?: boolean;
					last_name?: string | null;
					onboarding_completed_at?: string | null;
					onboarding_status?: string | null;
					phone?: string | null;
					status?: string;
					storage_grandfathered_at?: string | null;
					stripe_customer_id?: string | null;
					subscription_cancel_at_period_end?: boolean | null;
					subscription_current_period_end?: string | null;
					subscription_id?: string | null;
					subscription_plan?: string | null;
					subscription_source?: string | null;
					subscription_status?: string | null;
					subscription_updated_at?: string | null;
					trial_ends_at?: string | null;
					updated_at?: string | null;
				};
				Update: {
					anonymized_at?: string | null;
					avatar_url?: string | null;
					created_at?: string | null;
					deletion_requested_at?: string | null;
					email?: string;
					emergency_contact_name?: string | null;
					emergency_contact_phone?: string | null;
					emergency_contact_relationship?: string | null;
					first_name?: string | null;
					full_name?: string;
					id?: string;
					identity_verification_data?: Json | null;
					identity_verification_error?: string | null;
					identity_verification_session_id?: string | null;
					identity_verification_status?: string | null;
					identity_verified_at?: string | null;
					is_admin?: boolean;
					last_name?: string | null;
					onboarding_completed_at?: string | null;
					onboarding_status?: string | null;
					phone?: string | null;
					status?: string;
					storage_grandfathered_at?: string | null;
					stripe_customer_id?: string | null;
					subscription_cancel_at_period_end?: boolean | null;
					subscription_current_period_end?: string | null;
					subscription_id?: string | null;
					subscription_plan?: string | null;
					subscription_source?: string | null;
					subscription_status?: string | null;
					subscription_updated_at?: string | null;
					trial_ends_at?: string | null;
					updated_at?: string | null;
				};
				Relationships: [];
			};
			vendors: {
				Row: {
					created_at: string;
					email: string | null;
					hourly_rate: number | null;
					id: string;
					name: string;
					notes: string | null;
					owner_user_id: string;
					phone: string | null;
					status: string;
					trade: string;
					updated_at: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string;
					email?: string | null;
					hourly_rate?: number | null;
					id?: string;
					name: string;
					notes?: string | null;
					owner_user_id: string;
					phone?: string | null;
					status?: string;
					trade: string;
					updated_at?: string;
				};
				Update: {
					created_at?: string;
					email?: string | null;
					hourly_rate?: number | null;
					id?: string;
					name?: string;
					notes?: string | null;
					owner_user_id?: string;
					phone?: string | null;
					status?: string;
					trade?: string;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: "vendors_owner_user_id_fkey";
						columns: ["owner_user_id"];
						isOneToOne: false;
						referencedRelation: "users";
						referencedColumns: ["id"];
					},
				];
			};
			webhook_attempts: {
				Row: {
					created_at: string | null;
					failure_reason: string | null;
					id: string;
					last_attempted_at: string | null;
					retry_count: number | null;
					status: string;
					updated_at: string | null;
					webhook_event_id: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					failure_reason?: string | null;
					id?: string;
					last_attempted_at?: string | null;
					retry_count?: number | null;
					status: string;
					updated_at?: string | null;
					webhook_event_id: string;
				};
				Update: {
					created_at?: string | null;
					failure_reason?: string | null;
					id?: string;
					last_attempted_at?: string | null;
					retry_count?: number | null;
					status?: string;
					updated_at?: string | null;
					webhook_event_id?: string;
				};
				Relationships: [
					{
						foreignKeyName: "webhook_attempts_webhook_event_id_fkey";
						columns: ["webhook_event_id"];
						isOneToOne: false;
						referencedRelation: "webhook_events";
						referencedColumns: ["id"];
					},
				];
			};
			webhook_events: {
				Row: {
					created_at: string | null;
					event_type: string;
					external_id: string | null;
					id: string;
					processed_at: string | null;
					raw_payload: NonNullable<Json>;
					webhook_source: string;
				};
				ComputedFields: never;
				Insert: {
					created_at?: string | null;
					event_type: string;
					external_id?: string | null;
					id?: string;
					processed_at?: string | null;
					raw_payload: NonNullable<Json>;
					webhook_source?: string;
				};
				Update: {
					created_at?: string | null;
					event_type?: string;
					external_id?: string | null;
					id?: string;
					processed_at?: string | null;
					raw_payload?: NonNullable<Json>;
					webhook_source?: string;
				};
				Relationships: [];
			};
			webhook_metrics: {
				Row: {
					average_latency_ms: number | null;
					created_at: string | null;
					date: string;
					event_type: string;
					id: string;
					total_failed: number | null;
					total_processed: number | null;
					total_received: number | null;
				};
				ComputedFields: never;
				Insert: {
					average_latency_ms?: number | null;
					created_at?: string | null;
					date: string;
					event_type: string;
					id?: string;
					total_failed?: number | null;
					total_processed?: number | null;
					total_received?: number | null;
				};
				Update: {
					average_latency_ms?: number | null;
					created_at?: string | null;
					date?: string;
					event_type?: string;
					id?: string;
					total_failed?: number | null;
					total_processed?: number | null;
					total_received?: number | null;
				};
				Relationships: [];
			};
		};
		Views: {
			pg_stat_monitor: {
				Row: {
					application_name: string | null;
					bucket: number | null;
					bucket_done: boolean | null;
					bucket_start_time: string | null;
					calls: number | null;
					client_ip: unknown;
					cmd_type: number | null;
					cmd_type_text: string | null;
					comments: string | null;
					cpu_sys_time: number | null;
					cpu_user_time: number | null;
					datname: string | null;
					dbid: unknown;
					elevel: number | null;
					jit_deform_count: number | null;
					jit_deform_time: number | null;
					jit_emission_count: number | null;
					jit_emission_time: number | null;
					jit_functions: number | null;
					jit_generation_time: number | null;
					jit_inlining_count: number | null;
					jit_inlining_time: number | null;
					jit_optimization_count: number | null;
					jit_optimization_time: number | null;
					local_blk_read_time: number | null;
					local_blk_write_time: number | null;
					local_blks_dirtied: number | null;
					local_blks_hit: number | null;
					local_blks_read: number | null;
					local_blks_written: number | null;
					max_exec_time: number | null;
					max_plan_time: number | null;
					mean_exec_time: number | null;
					mean_plan_time: number | null;
					message: string | null;
					min_exec_time: number | null;
					min_plan_time: number | null;
					minmax_stats_since: string | null;
					pgsm_query_id: number | null;
					planid: number | null;
					plans: number | null;
					query: string | null;
					query_plan: string | null;
					queryid: number | null;
					relations: string[] | null;
					resp_calls: string[] | null;
					rows: number | null;
					shared_blk_read_time: number | null;
					shared_blk_write_time: number | null;
					shared_blks_dirtied: number | null;
					shared_blks_hit: number | null;
					shared_blks_read: number | null;
					shared_blks_written: number | null;
					sqlcode: string | null;
					stats_since: string | null;
					stddev_exec_time: number | null;
					stddev_plan_time: number | null;
					temp_blk_read_time: number | null;
					temp_blk_write_time: number | null;
					temp_blks_read: number | null;
					temp_blks_written: number | null;
					top_query: string | null;
					top_queryid: number | null;
					toplevel: boolean | null;
					total_exec_time: number | null;
					total_plan_time: number | null;
					userid: unknown;
					username: string | null;
					wal_bytes: number | null;
					wal_fpi: number | null;
					wal_records: number | null;
				};
				ComputedFields: never;
				Relationships: [];
			};
			tenant_communication_history: {
				Row: {
					body: string | null;
					channel: string | null;
					email_status: string | null;
					id: string | null;
					occurred_at: string | null;
					period_month: string | null;
					sent_to: string | null;
					source: string | null;
					subject: string | null;
					tenant_id: string | null;
				};
				ComputedFields: never;
				Relationships: [];
			};
		};
		Functions: {
			acquire_internal_event_lock: {
				Args: {
					p_event_name: string;
					p_idempotency_key: string;
					p_payload_hash: string;
				};
				Returns: {
					lock_acquired: boolean;
				}[];
			};
			acquire_webhook_event_lock_with_id: {
				Args: {
					p_event_type: string;
					p_external_id: string;
					p_raw_payload?: Json;
					p_webhook_source: string;
				};
				Returns: {
					lock_acquired: boolean;
					webhook_event_id: string;
				}[];
			};
			anonymize_deleted_user: {
				Args: { p_user_id: string };
				Returns: undefined;
			};
			anonymize_old_rental_applications: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			assert_owner_can_write: {
				Args: Record<PropertyKey, never>;
				Returns: boolean;
			};
			audit_for_all_policies: {
				Args: { p_role: string };
				Returns: {
					policyname: string;
					roles: string[];
					schemaname: string;
					tablename: string;
				}[];
			};
			auth_metadata_names: {
				Args: { email: string; meta: Json };
				Returns: {
					first_name: string;
					full_name: string;
					last_name: string;
				}[];
			};
			bank_file_rows: {
				Args: { p_rows: Json };
				Returns: {
					amount: number;
					description: string;
					line: number;
					occurrence: number;
					posted_on: string;
				}[];
			};
			bank_transaction_is_matched: {
				Args: { p_transaction_id: string };
				Returns: boolean;
			};
			bulk_import_create_lease: {
				Args: {
					p_end_date: string;
					p_grace_period_days?: number;
					p_lease_status?: string;
					p_payment_day: number;
					p_primary_tenant_id: string;
					p_rent_amount: number;
					p_rent_currency?: string;
					p_security_deposit: number;
					p_start_date: string;
					p_unit_id: string;
				};
				Returns: string;
			};
			calculate_maintenance_metrics: {
				Args: {
					p_user_id?: string;
					uid?: string;
					user_id?: string;
					user_id_param?: string;
				};
				Returns: {
					avg_cost: number;
					avg_resolution_hours: number;
					completed_count: number;
					emergency_count: number;
					high_priority_count: number;
					in_progress_count: number;
					low_priority_count: number;
					normal_priority_count: number;
					open_count: number;
					total_cost: number;
					total_requests: number;
				}[];
			};
			calculate_monthly_metrics: {
				Args: { p_today?: string; p_user_id: string };
				Returns: Json;
			};
			cancel_account_deletion: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			check_cron_health: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			check_rate_limit: {
				Args: {
					p_bucket_key: string;
					p_max_requests: number;
					p_window_ms: number;
				};
				Returns: {
					allowed: boolean;
					limit_value: number;
					remaining: number;
					reset_at_ms: number;
				}[];
			};
			check_stripe_sync_status: {
				Args: Record<PropertyKey, never>;
				Returns: {
					latest_created_at: string;
					latest_synced_at: string;
					row_count: number;
					staleness_hours: number;
					table_name: string;
				}[];
			};
			check_user_feature_access: {
				Args: { p_feature: string; p_user_id: string };
				Returns: boolean;
			};
			claim_key_date_reminders: {
				Args: { p_key_date_id?: string; p_limit?: number };
				Returns: {
					days_left: number;
					due_date: string;
					id: string;
					key_date_name: string;
					owner_email: string;
					owner_name: string;
					owner_user_id: string;
					property_id: string;
					property_name: string;
					subscription_plan: string;
					subscription_status: string;
				}[];
			};
			claim_lease_reminders: {
				Args: { p_limit?: number };
				Returns: {
					attempt_count: number;
					claimed_at: string | null;
					created_at: string;
					delivered_at: string | null;
					delivery_status: string;
					id: string;
					lease_end_date: string;
					lease_id: string;
					reminder_type: string;
					resend_message_id: string | null;
					sent_at: string;
				}[];
				SetofOptions: {
					from: "*";
					to: "lease_reminders";
					isOneToOne: false;
					isSetofReturn: true;
				};
			};
			claim_legal_acceptance: {
				Args: { p_privacy: string; p_terms: string };
				Returns: boolean;
			};
			claim_owner_digests: {
				Args: { p_limit?: number; p_owner_id?: string };
				Returns: {
					email: string;
					first_name: string;
					id: string;
					month: string;
					owner_user_id: string;
				}[];
			};
			claim_rent_late_alerts: {
				Args: { p_charge_id?: string; p_limit?: number };
				Returns: {
					amount: number;
					attempt_count: number;
					charge_id: string;
					due_date: string;
					grace_days: number;
					late_on: string;
					lease_id: string;
					owner_email: string;
					owner_name: string;
					owner_user_id: string;
					property_name: string;
					subscription_plan: string;
					subscription_status: string;
					tenant_name: string;
					unit_label: string;
				}[];
			};
			claim_signup_attribution: {
				Args: { p_attribution: Json };
				Returns: boolean;
			};
			claim_storage_object_deletions: {
				Args: { p_limit: number };
				Returns: {
					bucket_id: string;
					id: number;
					object_path: string;
				}[];
			};
			cleanup_analytics_events: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			cleanup_cron_job_run_details: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_deleted_property_photos: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_old_email_deliverability: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_old_errors: { Args: Record<PropertyKey, never>; Returns: number };
			cleanup_old_internal_events: {
				Args: { days_to_keep?: number };
				Returns: number;
			};
			cleanup_old_notifications: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_old_security_events: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_old_webhook_events: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_orphan_documents: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			cleanup_pg_net_http_responses: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_rate_limit_counters: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			cleanup_stripe_sync_history: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			complete_property_key_date: {
				Args: { p_due_date: string; p_id: string; p_today: string };
				Returns: string;
			};
			confirm_lease_subscription: {
				Args: { p_lease_id: string; p_subscription_id: string };
				Returns: undefined;
			};
			create_application_link: {
				Args: { p_expires_days?: number; p_unit_id: string };
				Returns: {
					expires_at: string;
					link_id: string;
					raw_token: string;
				}[];
			};
			create_expense_recurrence: {
				Args: {
					p_amount: number;
					p_category: string;
					p_description: string;
					p_end_date: string;
					p_frequency: string;
					p_property_id: string;
					p_start_date: string;
					p_today?: string;
					p_unit_id: string;
					p_vendor_name: string;
				};
				Returns: string;
			};
			create_notification: {
				Args: {
					p_action_url?: string;
					p_entity_id?: string;
					p_entity_type?: string;
					p_message?: string;
					p_title: string;
					p_type: string;
					p_user_id: string;
				};
				Returns: string;
			};
			cron_job_slot_counts: {
				Args: { p_jobname: string; p_schedule: string };
				Returns: {
					named_job_count: number;
					other_jobs_same_slot: number;
				}[];
			};
			custom_access_token_hook: { Args: { event: Json }; Returns: Json };
			dashboard_lease_position: {
				Args: { p_on: string; p_owner_id: string };
				Returns: {
					occupancy_rate: number;
					scheduled_rent: number;
					tenant_count: number;
				}[];
			};
			decode_error_level: { Args: { elevel: number }; Returns: string };
			deposit_checked_outflow: {
				Args: { p_amount: number; p_day: string; p_held: number };
				Returns: number;
			};
			deposit_lock_lease: { Args: { p_lease_id: string }; Returns: number };
			expense_occurrence_date: {
				Args: { p_n: number; p_start: string; p_step_months: number };
				Returns: string;
			};
			expense_recurrence_latest_entry_date: {
				Args: {
					p_frequency: string;
					p_next_due_date: string;
					p_recurrence_id: string;
					p_start_date: string;
				};
				Returns: string;
			};
			expense_recurrence_running: {
				Args: {
					p_active: boolean;
					p_end_date: string;
					p_next_due_date: string;
				};
				Returns: boolean;
			};
			expire_leases: { Args: Record<PropertyKey, never>; Returns: undefined };
			expire_trials: { Args: Record<PropertyKey, never>; Returns: number };
			finish_unit_turnover: {
				Args: { p_lease_id: string };
				Returns: undefined;
			};
			generate_lease_rent_charges: {
				Args: { p_lease_id: string };
				Returns: number;
			};
			generate_recurring_expenses: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			generate_rent_charges: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			get_admin_campaign_results: { Args: { p_weeks?: number }; Returns: Json };
			get_admin_campaign_steps: { Args: { p_weeks?: number }; Returns: Json };
			get_admin_leads: {
				Args: { p_campaign?: string; p_limit?: number; p_offset?: number };
				Returns: Json;
			};
			get_admin_owner_feedback: {
				Args: { p_limit?: number; p_offset?: number };
				Returns: {
					created_at: string;
					disliked: string;
					first_utm_campaign: string;
					first_utm_content: string;
					first_utm_source: string;
					first_utm_term: string;
					id: string;
					liked: string;
					owner_email: string;
					owner_full_name: string;
					owner_user_id: string;
					rating: number;
					signed_up_at: string;
					subscription_plan: string;
					subscription_status: string;
					total_count: number;
					trial_ends_at: string;
					wanted: string;
				}[];
			};
			get_application_context: {
				Args: { p_token_hash: string };
				Returns: {
					owner_display_name: string;
					property_label: string;
					reason: string;
					rent_amount: number;
					unit_label: string;
					valid: boolean;
				}[];
			};
			get_bank_deposits: { Args: Record<PropertyKey, never>; Returns: Json };
			get_bank_withdrawals: { Args: Record<PropertyKey, never>; Returns: Json };
			get_billing_insights: {
				Args: {
					end_date_param?: string;
					owner_id_param: string;
					start_date_param?: string;
				};
				Returns: Json;
			};
			get_blog_categories: {
				Args: Record<PropertyKey, never>;
				Returns: {
					name: string;
					post_count: number;
					slug: string;
				}[];
			};
			get_cmd_type: { Args: { cmd_type: number }; Returns: string };
			get_collection_rate: {
				Args: { p_month?: string; p_today?: string; p_user_id: string };
				Returns: {
					collected: number;
					rate: number;
					scheduled: number;
					tracked_leases: number;
					untracked_leases: number;
				}[];
			};
			get_common_errors: {
				Args: { hours_back?: number; limit_count?: number };
				Returns: {
					affected_users: number;
					error_message: string;
					error_type: string;
					last_occurrence: string;
					occurrences: number;
				}[];
			};
			get_current_owner_user_id: {
				Args: Record<PropertyKey, never>;
				Returns: string;
			};
			get_dashboard_data_v2: {
				Args: { p_today?: string; p_user_id: string };
				Returns: Json;
			};
			get_dashboard_stats: {
				Args: { p_today?: string; p_user_id: string };
				Returns: Json;
			};
			get_dashboard_time_series: {
				Args: {
					p_days?: number;
					p_metric_name: string;
					p_today?: string;
					p_user_id: string;
				};
				Returns: {
					date: string;
					value: number;
				}[];
			};
			get_deliverability_stats: {
				Args: { p_days?: number };
				Returns: {
					bounce_rate: number;
					bounced_count: number;
					complained_count: number;
					complaint_rate: number;
					delivered_count: number;
					opened_count: number;
					sent_count: number;
					template_tag: string;
				}[];
			};
			get_deposit_totals: { Args: { p_as_of: string }; Returns: Json };
			get_error_prone_users: {
				Args: { hours_back?: number; min_errors?: number };
				Returns: {
					error_count: number;
					error_types: string[];
					user_id: string;
				}[];
			};
			get_error_summary: {
				Args: { hours_back?: number };
				Returns: {
					error_count: number;
					error_type: string;
					last_occurrence: string;
					unique_users: number;
				}[];
			};
			get_esign_usage_current_month: {
				Args: Record<PropertyKey, never>;
				Returns: {
					cap: number;
					unlimited: boolean;
					used: number;
				}[];
			};
			get_expense_recurrence_bounds: {
				Args: { p_recurrence_id: string };
				Returns: Json;
			};
			get_expense_summary: {
				Args: {
					p_end_date?: string;
					p_start_date?: string;
					p_today?: string;
					p_user_id: string;
				};
				Returns: Json;
			};
			get_financial_overview: {
				Args: {
					p_end_date?: string;
					p_start_date?: string;
					p_today?: string;
					p_user_id: string;
				};
				Returns: Json;
			};
			get_funnel_stats: {
				Args: { p_from?: string; p_to?: string };
				Returns: Json;
			};
			get_gate_conversion_stats: {
				Args: { p_days?: number };
				Returns: {
					conversion_rate: number;
					distinct_users_hit: number;
					feature: string;
					gate_hits: number;
					upgrades_from_gate: number;
				}[];
			};
			get_histogram_timings: {
				Args: Record<PropertyKey, never>;
				Returns: string;
			};
			get_invoice_statistics: { Args: { p_user_id: string }; Returns: Json };
			get_lead_paint_compliance_report: {
				Args: Record<PropertyKey, never>;
				Returns: {
					compliance_percentage: number;
					compliant_leases: number;
					non_compliant_leases: number;
					total_pre_1978_leases: number;
				}[];
			};
			get_lease_ledger: { Args: { p_lease_id: string }; Returns: Json };
			get_lease_ledger_summary: {
				Args: { p_lease_id: string; p_today?: string };
				Returns: {
					balance: number;
					charges_total: number;
					credits_total: number;
					late_amount: number;
					late_count: number;
					receipts_total: number;
				}[];
			};
			get_lease_signing_context: {
				Args: { p_token_hash: string };
				Returns: {
					end_date: string;
					lease_id: string;
					lease_status: string;
					owner_name: string;
					owner_signed: boolean;
					property_label: string;
					reason: string;
					rent_amount: number;
					start_date: string;
					tenant_name: string;
					tenant_signed: boolean;
					unit_number: string;
					valid: boolean;
				}[];
			};
			get_lease_stats: {
				Args: { p_today?: string; p_user_id: string };
				Returns: Json;
			};
			get_maintenance_analytics: {
				Args: { p_today?: string; user_id: string };
				Returns: Json;
			};
			get_maintenance_stats: {
				Args: { p_month_start?: string; p_user_id: string };
				Returns: Json;
			};
			get_marketing_funnel: {
				Args: { p_days?: number };
				Returns: {
					events: number;
					owners: number;
					step: string;
					visits: number;
				}[];
			};
			get_metric_trend: {
				Args: { p_metric_name: string; p_period?: string; p_user_id: string };
				Returns: Json;
			};
			get_occupancy_trends_optimized: {
				Args: { p_months?: number; p_owner_id: string; p_today?: string };
				Returns: Json;
			};
			get_owner_storage_limit_gb: {
				Args: { p_owner: string };
				Returns: number;
			};
			get_owner_storage_usage: { Args: { p_owner: string }; Returns: number };
			get_property_performance_analytics: {
				Args: {
					p_after_property_id?: string;
					p_keyset?: boolean;
					p_limit?: number;
					p_property_id?: string;
					p_timeframe?: string;
					p_today?: string;
					p_user_id: string;
				};
				Returns: {
					net_income: number;
					occupancy_rate: number;
					property_id: string;
					property_name: string;
					timeframe: string;
					total_expenses: number;
					total_revenue: number;
				}[];
			};
			get_property_performance_cached: {
				Args: { p_user_id: string };
				Returns: Json;
			};
			get_property_performance_trends: {
				Args: { p_user_id: string };
				Returns: Json;
			};
			get_property_performance_with_trends: {
				Args: { p_limit?: number; p_timeframe?: string; p_user_id: string };
				Returns: {
					occupancy_rate: number;
					previous_revenue: number;
					property_id: string;
					property_name: string;
					timeframe: string;
					total_revenue: number;
					trend_percentage: number;
				}[];
			};
			get_rent_roll: {
				Args: { p_month: string; p_today?: string };
				Returns: Json;
			};
			get_repeated_bank_lines: {
				Args: { p_account_id: string; p_rows: Json };
				Returns: number[];
			};
			get_revenue_trends_optimized: {
				Args: { p_months?: number; p_today?: string; p_user_id: string };
				Returns: Json;
			};
			get_slow_rls_queries: {
				Args: { min_avg_time_ms?: number };
				Returns: {
					calls: number;
					max_time_ms: number;
					mean_time_ms: number;
					query_preview: string;
					total_time_ms: number;
				}[];
			};
			get_storage_usage_summary: {
				Args: Record<PropertyKey, never>;
				Returns: {
					limit_gb: number;
					used_bytes: number;
				}[];
			};
			get_stripe_customer_by_user_id: {
				Args: { p_user_id: string };
				Returns: string;
			};
			get_subscription_status: {
				Args: { p_customer_id: string };
				Returns: Json;
			};
			get_tenant_stats: { Args: { p_user_id: string }; Returns: Json };
			get_tenants_by_owner: { Args: { p_user_id: string }; Returns: string[] };
			get_tenants_with_lease_by_owner: {
				Args: { p_user_id: string };
				Returns: string[];
			};
			get_unit_stats: { Args: { p_user_id: string }; Returns: Json };
			get_user_dashboard_activities: {
				Args: { p_limit?: number; p_offset?: number; p_user_id: string };
				Returns: {
					activity_type: string;
					created_at: string;
					description: string;
					entity_id: string;
					entity_type: string;
					id: string;
					title: string;
					user_id: string;
				}[];
			};
			get_user_id_by_stripe_customer: {
				Args: { p_stripe_customer_id: string };
				Returns: string;
			};
			get_user_invoices: {
				Args: { p_limit?: number };
				Returns: {
					amount_due: number;
					amount_paid: number;
					created_at: string;
					customer_email: string;
					hosted_invoice_url: string;
					invoice_id: string;
					invoice_pdf: string;
					status: string;
				}[];
			};
			get_user_plan_limits: {
				Args: { p_user_id: string };
				Returns: {
					is_admin: boolean;
					properties_limit: number;
					units_limit: number;
				}[];
			};
			get_user_profile: { Args: { p_user_id: string }; Returns: Json };
			get_user_sessions: {
				Args: { p_user_id: string };
				Returns: {
					created_at: string;
					id: string;
					ip: unknown;
					updated_at: string;
					user_agent: string;
					user_id: string;
				}[];
			};
			health_check: { Args: Record<PropertyKey, never>; Returns: Json };
			histogram: {
				Args: { _bucket: number; _quryid: number };
				Returns: Record<string, unknown>[];
			};
			import_ad_spend: {
				Args: { p_from: string; p_rows: Json; p_to: string };
				Returns: number;
			};
			import_bank_transactions: {
				Args: {
					p_account_name: string;
					p_columns: Json;
					p_file_name: string;
					p_rows: Json;
				};
				Returns: Json;
			};
			invoke_send_lease_reminders: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			invoke_send_owner_digest: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			invoke_send_rent_late_alerts: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			invoke_storage_cleanup: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			invoke_trial_lifecycle: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
			is_notification_suppressed: {
				Args: { p_email: string };
				Returns: boolean;
			};
			js_trim: { Args: { p_value: string }; Returns: string };
			lease_activity_unit_label: {
				Args: { p_unit_id: string };
				Returns: string;
			};
			link_stripe_customer_to_user: {
				Args: { p_email: string; p_stripe_customer_id: string };
				Returns: string;
			};
			log_user_error: {
				Args: {
					p_context?: Json;
					p_error_code?: string;
					p_error_message?: string;
					p_error_stack?: string;
					p_error_type: string;
					p_ip_address?: unknown;
					p_user_agent?: string;
				};
				Returns: string;
			};
			maintenance_status_label: { Args: { p_status: string }; Returns: string };
			match_bank_deposit: {
				Args: {
					p_charges: Json;
					p_receipt_ids: string[];
					p_transaction_id: string;
				};
				Returns: undefined;
			};
			match_bank_withdrawal: {
				Args: {
					p_category?: string;
					p_expense_id?: string;
					p_property_id?: string;
					p_transaction_id: string;
					p_unit_id?: string;
					p_vendor_name?: string;
				};
				Returns: undefined;
			};
			match_blog_rag_chunks: {
				Args: { match_count?: number; query_embedding: string };
				Returns: {
					content: string;
					id: string;
					metadata: Json;
					similarity: number;
					source: string;
				}[];
			};
			meter_esign_send: {
				Args: { p_lease: string; p_owner: string };
				Returns: {
					allowed: boolean;
					cap: number;
					unlimited: boolean;
					used: number;
				}[];
			};
			occupy_units_for_started_leases: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			owner_can_write: { Args: Record<PropertyKey, never>; Returns: boolean };
			owner_digest: {
				Args: { p_month: string; p_owner_id: string };
				Returns: Json;
			};
			owner_email_confirmations: {
				Args: { p_owner_ids: string[] };
				Returns: {
					bounced: boolean;
					confirmed_at: string;
					owner_user_id: string;
				}[];
			};
			owner_local_day: { Args: { p_today: string }; Returns: string };
			owner_plan_admits: { Args: { p_user_id: string }; Returns: boolean };
			pg_stat_monitor_internal: {
				Args: { showtext: boolean };
				Returns: Record<string, unknown>[];
			};
			pg_stat_monitor_reset: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			pg_stat_monitor_version: {
				Args: Record<PropertyKey, never>;
				Returns: string;
			};
			pgsm_create_11_view: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			pgsm_create_13_view: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			pgsm_create_14_view: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			pgsm_create_15_view: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			pgsm_create_17_view: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			pgsm_create_view: { Args: Record<PropertyKey, never>; Returns: number };
			process_account_deletions: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			process_subscription_status_change: {
				Args: {
					p_new_status: string;
					p_subscription_failure_reason?: string;
					p_subscription_id: string;
				};
				Returns: undefined;
			};
			property_key_date_name: {
				Args: { p_kind: string; p_label: string };
				Returns: string;
			};
			purge_deleted_accounts: {
				Args: Record<PropertyKey, never>;
				Returns: number;
			};
			queue_key_date_reminders: {
				Args: { p_key_date_id?: string };
				Returns: number;
			};
			queue_lease_reminders: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			queue_rent_late_alerts: {
				Args: { p_lease_id?: string };
				Returns: number;
			};
			range: { Args: Record<PropertyKey, never>; Returns: string[] };
			reassign_document_category: {
				Args: { p_from_id: string; p_to_id: string };
				Returns: undefined;
			};
			record_application_conversion: {
				Args: { p_application_id: string; p_tenant_id: string };
				Returns: {
					reason: string;
					success: boolean;
				}[];
			};
			record_deposit_deduction: {
				Args: {
					p_amount: number;
					p_charge_id?: string;
					p_deducted_on: string;
					p_description: string;
					p_expense_id?: string;
					p_inspection_room_id?: string;
					p_lease_id: string;
					p_reason: string;
				};
				Returns: string;
			};
			record_deposit_received: {
				Args: {
					p_amount: number;
					p_held_where?: string;
					p_lease_id: string;
					p_received_date: string;
				};
				Returns: string;
			};
			record_deposit_returned: {
				Args: {
					p_amount: number;
					p_description?: string;
					p_lease_id: string;
					p_moved_out_on: string;
					p_returned_on: string;
				};
				Returns: string;
			};
			record_lease_signature: {
				Args: {
					p_lease_id: string;
					p_method?: string;
					p_signature_ip: string;
					p_signature_user_agent: string;
					p_signed_at: string;
				};
				Returns: {
					both_signed: boolean;
					error_message: string;
					success: boolean;
				}[];
			};
			rent_charge_is_late: {
				Args: {
					p_amount: number;
					p_due_date: string;
					p_grace: number;
					p_is_voided: boolean;
					p_paid: number;
					p_today: string;
					p_type: string;
				};
				Returns: boolean;
			};
			rent_ledger_leases: {
				Args: { p_owner_id: string };
				Returns: {
					lease_id: string;
					property_id: string;
				}[];
			};
			rent_ledger_receipts: {
				Args: { p_owner_id: string };
				Returns: {
					amount: number;
					charge_id: string;
					lease_id: string;
					property_id: string;
					received_date: string;
				}[];
			};
			rent_ledger_receipts_of_properties: {
				Args: {
					p_from: string;
					p_owner_id: string;
					p_property_ids: string[];
					p_to: string;
				};
				Returns: {
					amount: number;
					charge_id: string;
					lease_id: string;
					property_id: string;
					received_date: string;
				}[];
			};
			reorder_document_categories: {
				Args: { p_orders: Json };
				Returns: undefined;
			};
			request_account_deletion: {
				Args: Record<PropertyKey, never>;
				Returns: undefined;
			};
			require_stripe_schema: {
				Args: Record<PropertyKey, never>;
				Returns: boolean;
			};
			reverse_charge: {
				Args: { p_charge_id: string; p_today?: string };
				Returns: undefined;
			};
			reverse_deposit_entry: {
				Args: { p_entry_id: string; p_today?: string };
				Returns: undefined;
			};
			reverse_receipt: {
				Args: { p_receipt_id: string; p_today?: string };
				Returns: undefined;
			};
			revoke_application_link: {
				Args: { p_link_id: string };
				Returns: undefined;
			};
			revoke_user_session: {
				Args: { p_session_id: string; p_user_id: string };
				Returns: undefined;
			};
			search_documents: {
				Args: {
					p_categories?: string[];
					p_entity_type?: string;
					p_from?: string;
					p_limit?: number;
					p_offset?: number;
					p_query?: string;
					p_to?: string;
				};
				Returns: {
					created_at: string;
					description: string;
					document_type: string;
					entity_id: string;
					entity_type: string;
					file_path: string;
					file_size: number;
					id: string;
					mime_type: string;
					owner_user_id: string;
					storage_url: string;
					tags: string[];
					title: string;
					total_count: number;
				}[];
			};
			search_properties: {
				Args: { p_limit?: number; p_search_term: string; p_user_id: string };
				Returns: {
					address_line1: string;
					city: string;
					id: string;
					name: string;
					rank: number;
					state: string;
				}[];
			};
			seed_default_document_categories: {
				Args: { p_owner_user_id: string };
				Returns: undefined;
			};
			seed_storage_object_for_test: {
				Args: {
					p_bucket: string;
					p_bytes: number;
					p_name: string;
					p_owner: string;
				};
				Returns: string;
			};
			set_application_notes: {
				Args: { p_application_id: string; p_notes: string };
				Returns: undefined;
			};
			set_application_status: {
				Args: {
					p_application_id: string;
					p_disposition_reason?: string;
					p_status: string;
				};
				Returns: undefined;
			};
			set_deposit_moved_out: {
				Args: { p_lease_id: string; p_moved_out_on: string };
				Returns: undefined;
			};
			settle_storage_object_deletions: {
				Args: { p_done: number[]; p_error: string; p_failed: number[] };
				Returns: number;
			};
			sign_lease_with_token: {
				Args: {
					p_signature_ip: string;
					p_signature_user_agent: string;
					p_signed_at: string;
					p_signer_name?: string;
					p_token_hash: string;
				};
				Returns: {
					both_signed: boolean;
					error_message: string;
					lease_id: string;
					success: boolean;
				}[];
			};
			signup_email_bounced: { Args: { p_user_id: string }; Returns: boolean };
			start_lease_ledger: {
				Args: {
					p_balance_includes_month_rent?: boolean;
					p_first_month_rent?: number;
					p_lease_id: string;
					p_opening_balance: number;
					p_start_date: string;
				};
				Returns: undefined;
			};
			start_unit_turnover: { Args: { p_lease_id: string }; Returns: undefined };
			storage_object_owner: {
				Args: { p_bucket: string; p_name: string };
				Returns: string;
			};
			submit_rental_application: {
				Args: {
					p_ip: string;
					p_payload: Json;
					p_submission_id: string;
					p_token_hash: string;
					p_user_agent: string;
				};
				Returns: {
					application_id: string;
					reason: string;
					success: boolean;
				}[];
			};
			to_e164: { Args: { p_phone: string }; Returns: string };
			undo_bank_match: {
				Args: { p_today: string; p_transaction_id: string };
				Returns: undefined;
			};
			unit_display_label: { Args: { p_unit_number: string }; Returns: string };
			write_legal_acceptance: {
				Args: {
					p_privacy: string;
					p_provider: string;
					p_terms: string;
					p_user_id: string;
				};
				Returns: boolean;
			};
			write_signup_attribution: {
				Args: { p_attribution: Json; p_user_id: string };
				Returns: boolean;
			};
		};
		Enums: {
			[_ in never]: never;
		};
		CompositeTypes: {
			lease_stats_type: {
				total: number | null;
				active: number | null;
				expired: number | null;
				expiring_soon: number | null;
			};
			maintenance_priority_type: {
				low: number | null;
				normal: number | null;
				high: number | null;
				urgent: number | null;
			};
			maintenance_stats_type: {
				total: number | null;
				open: number | null;
				in_progress: number | null;
				completed: number | null;
				completed_today: number | null;
				avg_resolution_time: number | null;
				by_priority:
					| Database["public"]["CompositeTypes"]["maintenance_priority_type"]
					| null;
			};
			property_stats_type: {
				total: number | null;
				occupied: number | null;
				vacant: number | null;
				occupancy_rate: number | null;
				total_monthly_rent: number | null;
				average_rent: number | null;
			};
			revenue_stats_type: {
				monthly: number | null;
				yearly: number | null;
				growth: number | null;
			};
			tenant_stats_type: {
				total: number | null;
				active: number | null;
				inactive: number | null;
				new_this_month: number | null;
			};
			time_series_point_type: {
				date: string | null;
				value: number | null;
			};
			unit_stats_type: {
				total: number | null;
				occupied: number | null;
				vacant: number | null;
				maintenance: number | null;
				average_rent: number | null;
				available: number | null;
				occupancy_rate: number | null;
				occupancy_change: number | null;
				total_potential_rent: number | null;
				total_actual_rent: number | null;
			};
		};
	};
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
	keyof Database,
	"public"
>];

export type Tables<
	DefaultSchemaTableNameOrOptions extends
		| keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
				DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
		: never = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
			DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
			Row: infer R;
		}
		? R
		: never
	: DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
				DefaultSchema["Views"])
		? (DefaultSchema["Tables"] &
				DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
				Row: infer R;
			}
			? R
			: never
		: never;

export type TablesInsert<
	DefaultSchemaTableNameOrOptions extends
		| keyof DefaultSchema["Tables"]
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Insert: infer I;
		}
		? I
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Insert: infer I;
			}
			? I
			: never
		: never;

export type TablesUpdate<
	DefaultSchemaTableNameOrOptions extends
		| keyof DefaultSchema["Tables"]
		| { schema: keyof DatabaseWithoutInternals },
	TableName extends DefaultSchemaTableNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
		: never = never,
> = DefaultSchemaTableNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
			Update: infer U;
		}
		? U
		: never
	: DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
		? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
				Update: infer U;
			}
			? U
			: never
		: never;

export type Enums<
	DefaultSchemaEnumNameOrOptions extends
		| keyof DefaultSchema["Enums"]
		| { schema: keyof DatabaseWithoutInternals },
	EnumName extends DefaultSchemaEnumNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
		: never = never,
> = DefaultSchemaEnumNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
	: DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
		? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
		: never;

export type CompositeTypes<
	PublicCompositeTypeNameOrOptions extends
		| keyof DefaultSchema["CompositeTypes"]
		| { schema: keyof DatabaseWithoutInternals },
	CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
		schema: keyof DatabaseWithoutInternals;
	}
		? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
		: never = never,
> = PublicCompositeTypeNameOrOptions extends {
	schema: keyof DatabaseWithoutInternals;
}
	? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
	: PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
		? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
		: never;

export const Constants = {
	public: {
		Enums: {},
	},
} as const;
