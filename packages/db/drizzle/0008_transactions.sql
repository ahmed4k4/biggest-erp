CREATE TYPE "public"."attendance_kind" AS ENUM('IN', 'OUT');--> statement-breakpoint
CREATE TYPE "public"."attendance_status" AS ENUM('ON_TIME', 'EARLY', 'LATE', 'OVERTIME', 'EARLY_LEAVE', 'EXCUSED');--> statement-breakpoint
CREATE TYPE "public"."cash_movement_kind" AS ENUM('CASH_SALE', 'RETURN_CASH', 'EXPENSE', 'DEPOSIT', 'WITHDRAWAL');--> statement-breakpoint
CREATE TYPE "public"."expense_category" AS ENUM('RENT', 'UTILITIES', 'SALARIES', 'MAINTENANCE', 'SUPPLIES', 'MARKETING', 'TRANSPORT', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."inventory_movement_reason" AS ENUM('STOCK_RECEIPT', 'SALE', 'CANCEL_SALE', 'RETURN', 'TRANSFER_OUT', 'TRANSFER_IN', 'ORDER_RESERVE', 'ORDER_RELEASE', 'ADJUSTMENT', 'COUNT');--> statement-breakpoint
CREATE TYPE "public"."online_order_state" AS ENUM('PENDING', 'CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('CASH', 'CARD', 'TRANSFER', 'INSTAPAY', 'CREDIT');--> statement-breakpoint
CREATE TYPE "public"."sale_state" AS ENUM('POSTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."transfer_state" AS ENUM('DRAFT', 'APPROVED', 'PREPARING', 'IN_TRANSIT', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');--> statement-breakpoint
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"reason" "inventory_movement_reason" NOT NULL,
	"source_entity" text NOT NULL,
	"source_id" uuid,
	"unit_cost" bigint,
	"note" text,
	"device_id" uuid,
	"client_uuid" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_receipt_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"unit_cost" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"reference" varchar(30) NOT NULL,
	"supplier_name" text NOT NULL,
	"total_cost" bigint NOT NULL,
	"note" text,
	"created_by" uuid,
	"device_id" uuid,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "transfer_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"transfer_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"qty_sent" integer NOT NULL,
	"qty_received" integer DEFAULT 0 NOT NULL,
	"unit_cost" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_lines_qty_sent_positive" CHECK ("qty_sent" > 0),
	CONSTRAINT "transfer_lines_received_lte_sent" CHECK ("qty_received" >= 0 AND "qty_received" <= "qty_sent")
);
--> statement-breakpoint
CREATE TABLE "transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"reference" varchar(30) NOT NULL,
	"source_warehouse_id" uuid NOT NULL,
	"destination_warehouse_id" uuid NOT NULL,
	"state" "transfer_state" DEFAULT 'DRAFT' NOT NULL,
	"requested_by" uuid,
	"approved_by" uuid,
	"received_by" uuid,
	"approved_at" timestamp with time zone,
	"prepared_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"note" text,
	"device_id" uuid,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfers_distinct_warehouses" CHECK ("source_warehouse_id" <> "destination_warehouse_id"),
	CONSTRAINT "transfers_cancel_reason_when_cancelled" CHECK (("state" <> 'CANCELLED') OR ("cancel_reason" IS NOT NULL AND length(btrim("cancel_reason")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "return_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"reference" varchar(40) NOT NULL,
	"total_refund" bigint NOT NULL,
	"reason" text NOT NULL,
	"is_exchange_of" uuid,
	"created_by" uuid,
	"device_id" uuid,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "return_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"sale_line_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"refund_amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	"line_discount" bigint NOT NULL,
	"line_total" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"device_id" uuid,
	"cashier_id" uuid,
	"customer_id" uuid,
	"invoice_number" varchar(40) NOT NULL,
	"invoice_seq" integer NOT NULL,
	"state" "sale_state" DEFAULT 'POSTED' NOT NULL,
	"subtotal" bigint NOT NULL,
	"sale_discount" bigint NOT NULL,
	"tax" bigint NOT NULL,
	"total" bigint NOT NULL,
	"paid" bigint NOT NULL,
	"change_due" bigint NOT NULL,
	"payment_method" "payment_method" DEFAULT 'CASH' NOT NULL,
	"cancelled_reason" text,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"eta_receipt_id" text,
	"eta_status" varchar(20),
	"eta_qr_content" text,
	"eta_submitted_at" timestamp with time zone,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	"line_total" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_order_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_line_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"reserved_qty" integer NOT NULL,
	"reservation_of" uuid,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid,
	"customer_id" uuid,
	"order_number" varchar(30) NOT NULL,
	"state" "online_order_state" DEFAULT 'PENDING' NOT NULL,
	"subtotal" bigint NOT NULL,
	"shipping" bigint NOT NULL,
	"total" bigint NOT NULL,
	"ship_to_name" text,
	"ship_to_phone" varchar(20),
	"ship_to_address" text,
	"note" text,
	"cancelled_reason" text,
	"cancelled_at" timestamp with time zone,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cash_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"kind" "cash_movement_kind" NOT NULL,
	"amount" bigint NOT NULL,
	"sale_id" uuid,
	"note" text,
	"created_by" uuid,
	"device_id" uuid,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cashbox_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"cashbox_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"opened_by" uuid,
	"closed_by" uuid,
	"opening_balance" bigint NOT NULL,
	"expected_closing" bigint,
	"counted_closing" bigint,
	"difference" bigint,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"client_uuid" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cashboxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"currency" varchar(3) DEFAULT 'EGP' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"category" "expense_category" NOT NULL,
	"amount" bigint NOT NULL,
	"note" text NOT NULL,
	"created_by" uuid,
	"device_id" uuid,
	"client_uuid" uuid NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"kind" "attendance_kind" NOT NULL,
	"status" "attendance_status" NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"happened_at_device" timestamp with time zone NOT NULL,
	"happened_at_server" timestamp with time zone DEFAULT now() NOT NULL,
	"correction_of_id" uuid,
	"correction_reason" text,
	"approved_by" uuid,
	"work_date" text NOT NULL,
	"client_uuid" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipt_lines" ADD CONSTRAINT "stock_receipt_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipt_lines" ADD CONSTRAINT "stock_receipt_lines_receipt_id_stock_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."stock_receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipt_lines" ADD CONSTRAINT "stock_receipt_lines_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_lines" ADD CONSTRAINT "transfer_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_lines" ADD CONSTRAINT "transfer_lines_transfer_id_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_lines" ADD CONSTRAINT "transfer_lines_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_source_warehouse_id_warehouses_id_fk" FOREIGN KEY ("source_warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_destination_warehouse_id_warehouses_id_fk" FOREIGN KEY ("destination_warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_documents" ADD CONSTRAINT "return_documents_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_documents" ADD CONSTRAINT "return_documents_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_documents" ADD CONSTRAINT "return_documents_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_documents" ADD CONSTRAINT "return_documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_documents" ADD CONSTRAINT "return_documents_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_return_id_return_documents_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."return_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_sale_line_id_sale_lines_id_fk" FOREIGN KEY ("sale_line_id") REFERENCES "public"."sale_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_lines" ADD CONSTRAINT "return_lines_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_cashier_id_users_id_fk" FOREIGN KEY ("cashier_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_lines" ADD CONSTRAINT "online_order_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_lines" ADD CONSTRAINT "online_order_lines_order_id_online_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."online_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_lines" ADD CONSTRAINT "online_order_lines_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_reservations" ADD CONSTRAINT "online_order_reservations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_reservations" ADD CONSTRAINT "online_order_reservations_order_id_online_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."online_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_reservations" ADD CONSTRAINT "online_order_reservations_order_line_id_online_order_lines_id_fk" FOREIGN KEY ("order_line_id") REFERENCES "public"."online_order_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_reservations" ADD CONSTRAINT "online_order_reservations_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_order_reservations" ADD CONSTRAINT "online_order_reservations_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_session_id_cashbox_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."cashbox_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_cashbox_id_cashboxes_id_fk" FOREIGN KEY ("cashbox_id") REFERENCES "public"."cashboxes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashbox_sessions" ADD CONSTRAINT "cashbox_sessions_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashboxes" ADD CONSTRAINT "cashboxes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashboxes" ADD CONSTRAINT "cashboxes_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_session_id_cashbox_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."cashbox_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inv_mov_variant_warehouse_idx" ON "inventory_movements" USING btree ("variant_id","warehouse_id","occurred_at");--> statement-breakpoint
CREATE INDEX "inv_mov_warehouse_idx" ON "inventory_movements" USING btree ("warehouse_id","occurred_at");--> statement-breakpoint
CREATE INDEX "inv_mov_source_idx" ON "inventory_movements" USING btree ("source_entity","source_id");--> statement-breakpoint
CREATE INDEX "inv_mov_company_idx" ON "inventory_movements" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_mov_client_uuid_uq" ON "inventory_movements" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "stock_receipt_lines_receipt_idx" ON "stock_receipt_lines" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "stock_receipt_lines_variant_idx" ON "stock_receipt_lines" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "stock_receipt_lines_company_idx" ON "stock_receipt_lines" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_receipts_company_ref_uq" ON "stock_receipts" USING btree ("company_id","reference");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_receipts_client_uuid_uq" ON "stock_receipts" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "stock_receipts_warehouse_idx" ON "stock_receipts" USING btree ("warehouse_id","happened_at_server");--> statement-breakpoint
CREATE INDEX "stock_receipts_company_idx" ON "stock_receipts" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transfer_lines_transfer_variant_uq" ON "transfer_lines" USING btree ("transfer_id","variant_id");--> statement-breakpoint
CREATE INDEX "transfer_lines_transfer_idx" ON "transfer_lines" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "transfer_lines_variant_idx" ON "transfer_lines" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "transfer_lines_company_idx" ON "transfer_lines" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transfers_company_ref_uq" ON "transfers" USING btree ("company_id","reference");--> statement-breakpoint
CREATE UNIQUE INDEX "transfers_client_uuid_uq" ON "transfers" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "transfers_source_idx" ON "transfers" USING btree ("source_warehouse_id","state");--> statement-breakpoint
CREATE INDEX "transfers_destination_idx" ON "transfers" USING btree ("destination_warehouse_id","state");--> statement-breakpoint
CREATE INDEX "transfers_company_state_idx" ON "transfers" USING btree ("company_id","state","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "return_documents_company_ref_uq" ON "return_documents" USING btree ("company_id","reference");--> statement-breakpoint
CREATE UNIQUE INDEX "return_documents_client_uuid_uq" ON "return_documents" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "return_documents_sale_idx" ON "return_documents" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "return_documents_branch_time_idx" ON "return_documents" USING btree ("branch_id","happened_at_server");--> statement-breakpoint
CREATE INDEX "return_documents_company_idx" ON "return_documents" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "return_lines_return_idx" ON "return_lines" USING btree ("return_id");--> statement-breakpoint
CREATE INDEX "return_lines_sale_line_idx" ON "return_lines" USING btree ("sale_line_id");--> statement-breakpoint
CREATE INDEX "return_lines_variant_idx" ON "return_lines" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "return_lines_company_idx" ON "return_lines" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "sale_lines_sale_idx" ON "sale_lines" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_lines_variant_idx" ON "sale_lines" USING btree ("variant_id","created_at");--> statement-breakpoint
CREATE INDEX "sale_lines_company_idx" ON "sale_lines" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_client_uuid_uq" ON "sales" USING btree ("client_uuid");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_branch_device_seq_uq" ON "sales" USING btree ("branch_id","device_id","invoice_seq");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_invoice_number_uq" ON "sales" USING btree ("company_id","invoice_number");--> statement-breakpoint
CREATE INDEX "sales_branch_time_idx" ON "sales" USING btree ("branch_id","happened_at_server");--> statement-breakpoint
CREATE INDEX "sales_customer_idx" ON "sales" USING btree ("customer_id","happened_at_server");--> statement-breakpoint
CREATE INDEX "sales_cashier_idx" ON "sales" USING btree ("cashier_id","happened_at_server");--> statement-breakpoint
CREATE INDEX "sales_company_state_idx" ON "sales" USING btree ("company_id","state");--> statement-breakpoint
CREATE INDEX "sales_warehouse_idx" ON "sales" USING btree ("warehouse_id");--> statement-breakpoint
CREATE INDEX "online_order_lines_order_idx" ON "online_order_lines" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "online_order_lines_variant_idx" ON "online_order_lines" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "online_order_lines_company_idx" ON "online_order_lines" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "oor_order_idx" ON "online_order_reservations" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "oor_variant_warehouse_idx" ON "online_order_reservations" USING btree ("variant_id","warehouse_id","created_at");--> statement-breakpoint
CREATE INDEX "oor_reservation_of_idx" ON "online_order_reservations" USING btree ("reservation_of");--> statement-breakpoint
CREATE INDEX "oor_company_idx" ON "online_order_reservations" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "oor_warehouse_idx" ON "online_order_reservations" USING btree ("warehouse_id");--> statement-breakpoint
CREATE UNIQUE INDEX "online_orders_number_uq" ON "online_orders" USING btree ("company_id","order_number");--> statement-breakpoint
CREATE UNIQUE INDEX "online_orders_client_uuid_uq" ON "online_orders" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "online_orders_customer_idx" ON "online_orders" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "online_orders_state_idx" ON "online_orders" USING btree ("company_id","state","created_at");--> statement-breakpoint
CREATE INDEX "online_orders_branch_idx" ON "online_orders" USING btree ("branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_movements_client_uuid_uq" ON "cash_movements" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "cash_movements_session_kind_idx" ON "cash_movements" USING btree ("session_id","kind");--> statement-breakpoint
CREATE INDEX "cash_movements_sale_idx" ON "cash_movements" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "cash_movements_company_idx" ON "cash_movements" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cashbox_sessions_client_uuid_uq" ON "cashbox_sessions" USING btree ("client_uuid");--> statement-breakpoint
CREATE UNIQUE INDEX "cashbox_sessions_one_open_uq" ON "cashbox_sessions" USING btree ("cashbox_id") WHERE "closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "cashbox_sessions_cashbox_idx" ON "cashbox_sessions" USING btree ("cashbox_id","opened_at");--> statement-breakpoint
CREATE INDEX "cashbox_sessions_branch_time_idx" ON "cashbox_sessions" USING btree ("branch_id","opened_at");--> statement-breakpoint
CREATE INDEX "cashbox_sessions_company_idx" ON "cashbox_sessions" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cashboxes_branch_name_uq" ON "cashboxes" USING btree ("branch_id","name");--> statement-breakpoint
CREATE INDEX "cashboxes_company_idx" ON "cashboxes" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_client_uuid_uq" ON "expenses" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "expenses_session_idx" ON "expenses" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "expenses_company_category_idx" ON "expenses" USING btree ("company_id","category","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_events_client_uuid_uq" ON "attendance_events" USING btree ("client_uuid");--> statement-breakpoint
CREATE INDEX "attendance_events_user_day_idx" ON "attendance_events" USING btree ("user_id","work_date","happened_at_device");--> statement-breakpoint
CREATE INDEX "attendance_events_branch_day_idx" ON "attendance_events" USING btree ("branch_id","work_date");--> statement-breakpoint
CREATE INDEX "attendance_events_correction_idx" ON "attendance_events" USING btree ("correction_of_id");--> statement-breakpoint
CREATE INDEX "attendance_events_company_idx" ON "attendance_events" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "attendance_events_device_idx" ON "attendance_events" USING btree ("device_id");
--> statement-breakpoint

-- =============================================================================
-- Hand-written additions to 0008_transactions.sql.
--
-- Drizzle generated the tables and indexes; these are the parts it cannot
-- express: money defaults (bigint 0), FKs it could not infer (self-references),
-- CHECK constraints, and the updated_at trigger wiring. Invariants 1–15 live in
-- 0009_transaction_invariants.sql — this file only makes the columns correct.
-- =============================================================================

-- Money defaults. Drizzle cannot serialise a BigInt literal, so every piastres
-- column gets its zero default here. §2: bigint, never integer/numeric/float.
ALTER TABLE "stock_receipts"        ALTER COLUMN "total_cost"     SET DEFAULT 0;
ALTER TABLE "sales"                 ALTER COLUMN "subtotal"       SET DEFAULT 0;
ALTER TABLE "sales"                 ALTER COLUMN "sale_discount"  SET DEFAULT 0;
ALTER TABLE "sales"                 ALTER COLUMN "tax"            SET DEFAULT 0;
ALTER TABLE "sales"                 ALTER COLUMN "total"          SET DEFAULT 0;
ALTER TABLE "sales"                 ALTER COLUMN "paid"           SET DEFAULT 0;
ALTER TABLE "sales"                 ALTER COLUMN "change_due"     SET DEFAULT 0;
ALTER TABLE "sale_lines"            ALTER COLUMN "line_discount"  SET DEFAULT 0;
ALTER TABLE "return_documents"      ALTER COLUMN "total_refund"   SET DEFAULT 0;
ALTER TABLE "online_orders"         ALTER COLUMN "subtotal"       SET DEFAULT 0;
ALTER TABLE "online_orders"         ALTER COLUMN "shipping"       SET DEFAULT 0;
ALTER TABLE "online_orders"         ALTER COLUMN "total"          SET DEFAULT 0;

-- Self-referencing FKs (Drizzle cannot forward-reference a table it is defining).
ALTER TABLE "return_documents"
  ADD CONSTRAINT "return_documents_is_exchange_of_fk"
  FOREIGN KEY ("is_exchange_of") REFERENCES "return_documents"("id") ON DELETE set null;

ALTER TABLE "online_order_reservations"
  ADD CONSTRAINT "oor_reservation_of_fk"
  FOREIGN KEY ("reservation_of") REFERENCES "online_order_reservations"("id") ON DELETE restrict;

ALTER TABLE "attendance_events"
  ADD CONSTRAINT "attendance_events_correction_of_fk"
  FOREIGN KEY ("correction_of_id") REFERENCES "attendance_events"("id") ON DELETE restrict;

-- ── CHECK constraints ────────────────────────────────────────────────────────

-- Invariant 4: a line is positive and priced, and its stored total is exact.
ALTER TABLE "sale_lines"
  ADD CONSTRAINT "sale_lines_qty_positive" CHECK ("qty" > 0),
  ADD CONSTRAINT "sale_lines_price_non_negative" CHECK ("unit_price" >= 0),
  ADD CONSTRAINT "sale_lines_discount_non_negative" CHECK ("line_discount" >= 0),
  ADD CONSTRAINT "sale_lines_total_exact"
    CHECK ("line_total" = "qty" * "unit_price" - "line_discount");

-- Invariant 2: a cancelled sale must be fully explained.
ALTER TABLE "sales"
  ADD CONSTRAINT "sales_cancel_complete" CHECK (
    ("state" <> 'CANCELLED')
    OR ("cancelled_reason" IS NOT NULL
        AND length(btrim("cancelled_reason")) >= 5
        AND "cancelled_by" IS NOT NULL
        AND "cancelled_at" IS NOT NULL)
  );

ALTER TABLE "sales"
  ADD CONSTRAINT "sales_amounts_non_negative" CHECK (
    "subtotal" >= 0 AND "sale_discount" >= 0 AND "tax" >= 0
    AND "total" >= 0 AND "paid" >= 0
  );

-- Returns are positive quantities against an existing sale line.
ALTER TABLE "return_lines"
  ADD CONSTRAINT "return_lines_qty_positive" CHECK ("qty" > 0),
  ADD CONSTRAINT "return_lines_refund_non_negative" CHECK ("refund_amount" >= 0);

-- Receipts / orders.
ALTER TABLE "stock_receipt_lines"
  ADD CONSTRAINT "stock_receipt_lines_qty_positive" CHECK ("qty" > 0),
  ADD CONSTRAINT "stock_receipt_lines_cost_non_negative" CHECK ("unit_cost" >= 0);

ALTER TABLE "online_order_lines"
  ADD CONSTRAINT "online_order_lines_qty_positive" CHECK ("qty" > 0),
  ADD CONSTRAINT "online_order_lines_price_non_negative" CHECK ("unit_price" >= 0),
  ADD CONSTRAINT "online_order_lines_total_exact"
    CHECK ("line_total" = "qty" * "unit_price");

-- Invariant 13: a reservation is positive and a release points at its origin.
ALTER TABLE "online_order_reservations"
  ADD CONSTRAINT "reservation_qty_non_zero" CHECK ("reserved_qty" <> 0),
  ADD CONSTRAINT "reservation_release_shape"
    CHECK (
      ("reserved_qty" > 0 AND "reservation_of" IS NULL)
      OR ("reserved_qty" < 0 AND "reservation_of" IS NOT NULL)
    );

-- Invariant 15: an expense is positive or can be ignored.
ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "expenses_note_min_length" CHECK (length(btrim("note")) >= 3);

-- A cash movement is a positive magnitude; the kind carries the sign.
ALTER TABLE "cash_movements"
  ADD CONSTRAINT "cash_movements_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "cash_movements_sale_required_for_sale_kinds" CHECK (
    ("kind" NOT IN ('CASH_SALE', 'RETURN_CASH')) OR "sale_id" IS NOT NULL
  );

-- A cash-sale movement is posted once per sale; a retry cannot double it.
ALTER TABLE "cash_movements"
  ADD CONSTRAINT "cash_movements_cash_sale_unique" UNIQUE ("sale_id", "kind");

-- The ledger never records a no-op movement.
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inv_movements_qty_non_zero" CHECK ("qty" <> 0);

-- Invariant 10: both clocks and the device are mandatory on attendance.
ALTER TABLE "attendance_events"
  ADD CONSTRAINT "attendance_both_clocks" CHECK (
    "happened_at_device" IS NOT NULL AND "happened_at_server" IS NOT NULL
    AND "device_id" IS NOT NULL
  );

-- Invariant 11: a correction names its original, its reason and its approver.
ALTER TABLE "attendance_events"
  ADD CONSTRAINT "attendance_correction_complete" CHECK (
    ("correction_of_id" IS NULL
      AND "correction_reason" IS NULL
      AND "approved_by" IS NULL)
    OR ("correction_of_id" IS NOT NULL
      AND "correction_reason" IS NOT NULL
      AND length(btrim("correction_reason")) >= 5
      AND "approved_by" IS NOT NULL)
  );

-- ── updated_at maintenance (the Phase-2 helper, applied to the new tables) ──
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stock_receipts','transfers','transfer_lines','sales','return_documents',
    'online_orders','cashboxes','cashbox_sessions','attendance_events'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%1$s BEFORE UPDATE ON %1$I
       FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at()', t);
  END LOOP;
END;
$$;
