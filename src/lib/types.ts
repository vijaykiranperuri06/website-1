export type UserRole = 'admin' | 'manager' | 'captain' | 'steward' | 'kitchen' | 'pickup';

export interface SectionInfo {
  id: number;
  name: string;
  code: string;
  floor: string;
  description?: string;
  is_open: boolean;
  closed_reason?: string;
}

export interface DepartmentInfo {
  id: number;
  name: string;
  code: string;
  display_order: number;
  sla_minutes: number;
  color: string;
}

export interface UserProfile {
  id: number;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  username: string;
  role: UserRole;
  department_id: number | null;
  department_name?: string | null;
  department_code?: string | null;
  department_color?: string | null;
  shift: 'Morning' | 'Evening' | 'Split' | 'Full Day';
  is_available: boolean;
  is_active: boolean;
  hired_date?: string;
  sections: SectionInfo[];
  section_ids: number[];
}

export interface RestaurantTable {
  id: number;
  table_number: string;
  section_id: number;
  section_name?: string;
  floor?: string;
  section_open?: boolean;
  capacity: number;
  status: 'Available' | 'Occupied' | 'Ordered' | 'Preparing' | 'Ready' | 'Served' | 'Billing';
  is_locked: boolean;
  locked_reason?: string;
  locked_by_name?: string;
  club_group_id?: number | null;
  club_label?: string | null;
  qr_token: string;
  active_order_id?: number | null;
  active_order_number?: string | null;
  active_bill_id?: number | null;
  active_bill_status?: string | null;
  item_count?: number;
  running_total?: number;
  guest_count?: number;
  bill_id?: number | null;
  payment_status?: string | null;
  awaiting_serve_count?: number;
  served_count?: number;
}

export interface MenuCategory {
  id: number;
  name: string;
  description: string;
  display_order: number;
}

export interface MenuItem {
  id: number;
  category_id: number;
  department_id: number;
  name: string;
  code: string;
  description: string;
  price: number;
  is_veg: boolean;
  is_bestseller: boolean;
  prep_time_mins: number;
  spice_level: 'None' | 'Mild' | 'Medium' | 'Hot';
  image_url: string;
  is_available: boolean;
  department_name: string;
  department_color?: string;
  category_name: string;
}

export interface OrderItemRecord {
  id: number;
  order_id: number;
  kot_id: number;
  kot_number?: string;
  menu_item_id: number;
  department_id: number;
  department_name?: string;
  department_color?: string;
  item_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  special_instructions: string;
  status: 'Pending' | 'Preparing' | 'Ready' | 'PickedUp' | 'Delivered' | 'Served';
  table_number?: string;
  section_name?: string;
  section_id?: number;
  captain_name?: string;
  pickup_boy_name?: string;
  steward_name?: string;
  created_at: string;
  started_at?: string | null;
  ready_at?: string | null;
  picked_up_at?: string | null;
  delivered_at?: string | null;
  served_at?: string | null;
  prep_seconds?: number | null;
  serve_seconds?: number | null;
}

export interface KotRecord {
  id: number;
  kot_number: string;
  order_id: number;
  table_id: number;
  table_number?: string;
  section_name?: string;
  department_id: number;
  department_name?: string;
  department_color?: string;
  sla_minutes?: number;
  captain_name?: string;
  order_number?: string;
  order_notes?: string;
  status: 'Pending' | 'Preparing' | 'Ready' | 'PickedUp' | 'Delivered' | 'Served';
  created_at: string;
  started_at?: string | null;
  ready_at?: string | null;
  prep_seconds?: number | null;
  items?: OrderItemRecord[];
  item_count?: number;
  items_summary?: string;
}

export interface BillRecord {
  id: number;
  bill_number: string;
  order_id: number;
  table_id: number;
  table_number?: string;
  section_name?: string;
  captain_name?: string;
  customer_id?: number | null;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  cgst_percent: number;
  sgst_percent: number;
  tax_amount: number;
  service_charge: number;
  grand_total: number;
  payment_status: 'Pending' | 'Paid' | 'Void';
  payment_method: string;
  payment_reference?: string;
  pos_synced: boolean;
  pos_bill_ref?: string;
  pos_synced_at?: string | null;
  feedback_token: string;
  feedback_requested_at?: string | null;
  generated_at: string;
  paid_at?: string | null;
}

export interface NotificationItem {
  id: number;
  channel: 'in_app' | 'whatsapp';
  recipient_phone?: string;
  title: string;
  message: string;
  entity_type?: string;
  entity_id?: number;
  delivery_status: string;
  is_read: boolean;
  created_at: string;
}
