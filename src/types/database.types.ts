
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "announcements": {
                  Row: {
                    "author_id": string,"author_name": string,"author_role": string,"content": string,"created_at": string | null,"expires_at": string | null,"group_id": string | null,"id": string,"is_pinned": boolean | null,"priority": string,"scope": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name": string,"author_role": string,"content": string,"created_at"?: string | null,"expires_at"?: string | null,"group_id"?: string | null,"id"?: string,"is_pinned"?: boolean | null,"priority"?: string,"scope"?: string,"title": string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"author_role"?: string,"content"?: string,"created_at"?: string | null,"expires_at"?: string | null,"group_id"?: string | null,"id"?: string,"is_pinned"?: boolean | null,"priority"?: string,"scope"?: string,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"applicants": {
                  Row: {
                    "applied_at": string,"bio": string,"digiskill_id": string | null,"email": string,"follow_up_notes": string | null,"id": string,"name": string,"phone": string,"portfolio_url": string | null,"preferred_group_id": string,"rejection_reason": string | null,"specialties": (string)[],"status": string,"years_of_experience": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "applied_at"?: string,"bio"?: string,"digiskill_id"?: string | null,"email"?: string,"follow_up_notes"?: string | null,"id"?: string,"name"?: string,"phone"?: string,"portfolio_url"?: string | null,"preferred_group_id"?: string,"rejection_reason"?: string | null,"specialties"?: (string)[],"status"?: string,"years_of_experience"?: number | null
                  }
                  Update: {
                    "applied_at"?: string,"bio"?: string,"digiskill_id"?: string | null,"email"?: string,"follow_up_notes"?: string | null,"id"?: string,"name"?: string,"phone"?: string,"portfolio_url"?: string | null,"preferred_group_id"?: string,"rejection_reason"?: string | null,"specialties"?: (string)[],"status"?: string,"years_of_experience"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"assignments": {
                  Row: {
                    "assigned_to_user_id": string,"comments": Json | null,"created_at": string | null,"currency": string,"deadline": string,"deliverables": Json | null,"description": string,"id": string,"payout_amount": number,"project_id": string,"status": string,"submission_notes": string | null,"submitted_at": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to_user_id": string,"comments"?: Json | null,"created_at"?: string | null,"currency"?: string,"deadline": string,"deliverables"?: Json | null,"description": string,"id"?: string,"payout_amount"?: number,"project_id": string,"status"?: string,"submission_notes"?: string | null,"submitted_at"?: string | null,"title": string
                  }
                  Update: {
                    "assigned_to_user_id"?: string,"comments"?: Json | null,"created_at"?: string | null,"currency"?: string,"deadline"?: string,"deliverables"?: Json | null,"description"?: string,"id"?: string,"payout_amount"?: number,"project_id"?: string,"status"?: string,"submission_notes"?: string | null,"submitted_at"?: string | null,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string,"actor_name": string,"actor_role": string,"details": string,"id": string,"target_id": string | null,"timestamp": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id": string,"actor_name": string,"actor_role": string,"details": string,"id"?: string,"target_id"?: string | null,"timestamp"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string,"actor_name"?: string,"actor_role"?: string,"details"?: string,"id"?: string,"target_id"?: string | null,"timestamp"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"certificates": {
                  Row: {
                    "client_name": string,"closing_paragraph": string | null,"contact_address": string | null,"contact_email": string | null,"contact_phone": string | null,"created_at": string | null,"document_title": string,"duration_text": string | null,"end_date": string | null,"evaluation_criteria": Json | null,"id": string,"intro_paragraph": string | null,"issued_by": string,"issued_date": string,"member_dgh_id": string,"member_id": string,"member_name": string,"pdf_config": Json | null,"project_details": string | null,"qr_code_url": string,"role_title": string,"signatory_name": string | null,"signatory_title": string | null,"start_date": string,"status": string,"stipend_terms": string | null,"template_id": string | null,"type": string,"watermark_text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_name": string,"closing_paragraph"?: string | null,"contact_address"?: string | null,"contact_email"?: string | null,"contact_phone"?: string | null,"created_at"?: string | null,"document_title"?: string,"duration_text"?: string | null,"end_date"?: string | null,"evaluation_criteria"?: Json | null,"id"?: string,"intro_paragraph"?: string | null,"issued_by": string,"issued_date": string,"member_dgh_id": string,"member_id": string,"member_name": string,"pdf_config"?: Json | null,"project_details"?: string | null,"qr_code_url"?: string,"role_title": string,"signatory_name"?: string | null,"signatory_title"?: string | null,"start_date": string,"status"?: string,"stipend_terms"?: string | null,"template_id"?: string | null,"type"?: string,"watermark_text"?: string | null
                  }
                  Update: {
                    "client_name"?: string,"closing_paragraph"?: string | null,"contact_address"?: string | null,"contact_email"?: string | null,"contact_phone"?: string | null,"created_at"?: string | null,"document_title"?: string,"duration_text"?: string | null,"end_date"?: string | null,"evaluation_criteria"?: Json | null,"id"?: string,"intro_paragraph"?: string | null,"issued_by"?: string,"issued_date"?: string,"member_dgh_id"?: string,"member_id"?: string,"member_name"?: string,"pdf_config"?: Json | null,"project_details"?: string | null,"qr_code_url"?: string,"role_title"?: string,"signatory_name"?: string | null,"signatory_title"?: string | null,"start_date"?: string,"status"?: string,"stipend_terms"?: string | null,"template_id"?: string | null,"type"?: string,"watermark_text"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"leads": {
                  Row: {
                    "assigned_to": string | null,"budget_range": string,"client_name": string,"company_name": string | null,"created_at": string | null,"email": string,"id": string,"referral_source": string | null,"scope_description": string,"status": string,"target_group_id": string,"timeline": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"budget_range": string,"client_name": string,"company_name"?: string | null,"created_at"?: string | null,"email": string,"id"?: string,"referral_source"?: string | null,"scope_description": string,"status"?: string,"target_group_id": string,"timeline": string
                  }
                  Update: {
                    "assigned_to"?: string | null,"budget_range"?: string,"client_name"?: string,"company_name"?: string | null,"created_at"?: string | null,"email"?: string,"id"?: string,"referral_source"?: string | null,"scope_description"?: string,"status"?: string,"target_group_id"?: string,"timeline"?: string
                  }
                  Relationships: [
                    
                  ]
                },"newsletter_subscribers": {
                  Row: {
                    "created_at": string,"email": string,"id": string,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"id"?: string,"source"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"id"?: string,"source"?: string
                  }
                  Relationships: [
                    
                  ]
                },"payouts": {
                  Row: {
                    "amount": number,"group_name": string,"id": string,"paid_at": string,"project_id": string,"project_title": string,"role_description": string,"share_pct": number,"user_id": string,"user_name": string,"user_role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"group_name"?: string,"id"?: string,"paid_at"?: string,"project_id"?: string,"project_title"?: string,"role_description"?: string,"share_pct"?: number,"user_id"?: string,"user_name"?: string,"user_role"?: string
                  }
                  Update: {
                    "amount"?: number,"group_name"?: string,"id"?: string,"paid_at"?: string,"project_id"?: string,"project_title"?: string,"role_description"?: string,"share_pct"?: number,"user_id"?: string,"user_name"?: string,"user_role"?: string
                  }
                  Relationships: [
                    
                  ]
                },"projects": {
                  Row: {
                    "client_deposit": number | null,"client_name": string,"completed_date": string | null,"created_at": string | null,"currency": string,"custom_freelancer_share": number | null,"custom_group_leader_share": number | null,"custom_management_share": number | null,"deliverables": Json | null,"group_id": string,"id": string,"lead_id": string | null,"payout_released": boolean | null,"split_type": string,"stage": string,"start_date": string,"target_delivery_date": string,"title": string,"total_budget": number,"updated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_deposit"?: number | null,"client_name": string,"completed_date"?: string | null,"created_at"?: string | null,"currency"?: string,"custom_freelancer_share"?: number | null,"custom_group_leader_share"?: number | null,"custom_management_share"?: number | null,"deliverables"?: Json | null,"group_id": string,"id"?: string,"lead_id"?: string | null,"payout_released"?: boolean | null,"split_type"?: string,"stage"?: string,"start_date": string,"target_delivery_date": string,"title": string,"total_budget"?: number,"updated_at"?: string | null
                  }
                  Update: {
                    "client_deposit"?: number | null,"client_name"?: string,"completed_date"?: string | null,"created_at"?: string | null,"currency"?: string,"custom_freelancer_share"?: number | null,"custom_group_leader_share"?: number | null,"custom_management_share"?: number | null,"deliverables"?: Json | null,"group_id"?: string,"id"?: string,"lead_id"?: string | null,"payout_released"?: boolean | null,"split_type"?: string,"stage"?: string,"start_date"?: string,"target_delivery_date"?: string,"title"?: string,"total_budget"?: number,"updated_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"settings": {
                  Row: {
                    "allow_independent_lead_gen": boolean,"auto_approve_leads": boolean,"default_freelancer_split_pct": number,"default_lead_gen_pct": number,"default_leader_split_pct": number,"default_management_split_pct": number,"id": string,"max_active_projects_per_freelancer": number,"min_freelancers_per_project": number,"payout_hold_days": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_independent_lead_gen"?: boolean,"auto_approve_leads"?: boolean,"default_freelancer_split_pct"?: number,"default_lead_gen_pct"?: number,"default_leader_split_pct"?: number,"default_management_split_pct"?: number,"id"?: string,"max_active_projects_per_freelancer"?: number,"min_freelancers_per_project"?: number,"payout_hold_days"?: number,"updated_at"?: string
                  }
                  Update: {
                    "allow_independent_lead_gen"?: boolean,"auto_approve_leads"?: boolean,"default_freelancer_split_pct"?: number,"default_lead_gen_pct"?: number,"default_leader_split_pct"?: number,"default_management_split_pct"?: number,"id"?: string,"max_active_projects_per_freelancer"?: number,"min_freelancers_per_project"?: number,"payout_hold_days"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"site_content": {
                  Row: {
                    "data": NonNullable<Json>,"id": string,"updated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "data": NonNullable<Json>,"id"?: string,"updated_at"?: string | null
                  }
                  Update: {
                    "data"?: NonNullable<Json>,"id"?: string,"updated_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"users": {
                  Row: {
                    "auth_user_id": string | null,"avatar_url": string | null,"bio": string | null,"created_at": string | null,"custom_permissions": Json | null,"email": string,"group_id": string | null,"id": string,"is_first_login": boolean | null,"join_year": number | null,"member_id": string,"name": string,"password_hash": string | null,"phone": string | null,"portfolio_url": string | null,"role": string,"role_tier": string,"short_info": string | null,"specialties": Json | null,"status": string,"title": string,"updated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id"?: string | null,"avatar_url"?: string | null,"bio"?: string | null,"created_at"?: string | null,"custom_permissions"?: Json | null,"email": string,"group_id"?: string | null,"id"?: string,"is_first_login"?: boolean | null,"join_year"?: number | null,"member_id"?: string,"name": string,"password_hash"?: string | null,"phone"?: string | null,"portfolio_url"?: string | null,"role"?: string,"role_tier"?: string,"short_info"?: string | null,"specialties"?: Json | null,"status"?: string,"title"?: string,"updated_at"?: string | null
                  }
                  Update: {
                    "auth_user_id"?: string | null,"avatar_url"?: string | null,"bio"?: string | null,"created_at"?: string | null,"custom_permissions"?: Json | null,"email"?: string,"group_id"?: string | null,"id"?: string,"is_first_login"?: boolean | null,"join_year"?: number | null,"member_id"?: string,"name"?: string,"password_hash"?: string | null,"phone"?: string | null,"portfolio_url"?: string | null,"role"?: string,"role_tier"?: string,"short_info"?: string | null,"specialties"?: Json | null,"status"?: string,"title"?: string,"updated_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "assignment_jsonb":
{ Args: { "p_notes": string }; Returns: Json
                           },
"assignment_squad":
{ Args: { "p_submission_notes": string }; Returns: string
                           },
"current_app_group_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_app_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_app_user_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"get_public_team_members":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_url": string,"bio": string,"group_id": string,"id": string,"name": string,"portfolio_url": string,"role": string,"role_tier": string,"short_info": string,"specialties": Json,"status": string,"title": string
            }[]
                           },
"has_ceo_master":
{ Args: { "p_perms": Json }; Returns: boolean
                           },
"is_assigned_to_assignment":
{ Args: { "p_assigned_to": string,"p_submission_notes": string }; Returns: boolean
                           },
"is_valid_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"next_member_id":
{ Args: { "p_join_year"?: number }; Returns: string
                           },
"verify_certificate":
{ Args: { "p_cert_id": string }; Returns: {
              "client_name": string,"closing_paragraph": string,"contact_address": string,"contact_email": string,"contact_phone": string,"created_at": string,"document_title": string,"duration_text": string,"end_date": string,"evaluation_criteria": Json,"id": string,"intro_paragraph": string,"issued_by": string,"issued_date": string,"member_dgh_id": string,"member_id": string,"member_name": string,"pdf_config": Json,"project_details": string,"qr_code_url": string,"role_title": string,"signatory_name": string,"signatory_title": string,"start_date": string,"status": string,"stipend_terms": string,"template_id": string,"type": string,"watermark_text": string
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
