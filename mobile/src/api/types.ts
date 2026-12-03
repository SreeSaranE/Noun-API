export interface AdminUser {
  id: string;
  email: string;
  role: string;
  is_active: boolean;
}

export interface OverviewStats {
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  total_tokens: number;
  estimated_cost: number;
  active_applications: number;
  active_providers: number;
  active_keys: number;
  rate_limit_events: number;
  avg_latency_ms: number;
}

export interface TimeSeriesPoint {
  bucket: string;
  requests: number;
  errors: number;
  tokens: number;
  avg_latency_ms: number;
}

export interface BreakdownItem {
  id: string;
  label: string;
  requests: number;
  tokens: number;
  errors: number;
  estimated_cost: number;
}

export interface UsageResponse {
  timeseries: TimeSeriesPoint[];
  by_provider: BreakdownItem[];
  by_application: BreakdownItem[];
  by_model: BreakdownItem[];
  by_key: BreakdownItem[];
}

export interface ProviderItem {
  id: string;
  name: string;
  adapter_type: "gemini" | "nvidia_nim" | string;
  base_url: string;
  key_selection_strategy: string;
  is_enabled: boolean;
  health_status: string;
  consecutive_failures: number;
  circuit_open_until: string | null;
  created_at: string;
}

export interface ProviderKeyItem {
  id: string;
  provider_id: string;
  label: string;
  key_hint: string;
  status: string;
  priority: number;
  cooldown_until: string | null;
  manual_quota_limit: number | null;
  total_requests: number;
  successful_requests: number;
  failed_requests: number;
  rate_limit_events: number;
  estimated_tokens: number;
  last_used_at: string | null;
  created_at: string;
}

export interface AppKeyInfo {
  id: string;
  label: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ApplicationItem {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  allowed_providers: string[] | null;
  allowed_models: string[] | null;
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpd_limit: number | null;
  max_concurrent: number | null;
  last_request_at: string | null;
  created_at: string;
  total_requests: number;
  total_tokens: number;
  keys: AppKeyInfo[];
}

export interface ModelItem {
  id: string;
  provider_id: string;
  upstream_name: string;
  alias: string | null;
  is_enabled: boolean;
  context_limit: number | null;
  supports_streaming: boolean;
  supports_multimodal: boolean;
  input_cost_per_1m: number | null;
  output_cost_per_1m: number | null;
  created_at: string;
}

export interface AvailableModelItem {
  id: string;
  display_name: string | null;
  context_limit: number | null;
}

export interface RoutingPolicyItem {
  id: string;
  name: string;
  model_pattern: string;
  primary_provider_id: string;
  fallback_provider_ids: string[] | null;
  strategy_override: string | null;
  max_retries: number;
  timeout_seconds: number;
  is_enabled: boolean;
  created_at: string;
}

export interface RequestLogItem {
  id: string;
  application_id: string | null;
  application_name: string | null;
  provider_id: string | null;
  provider_name: string | null;
  provider_key_id: string | null;
  provider_key_label: string | null;
  model_requested: string;
  model_resolved: string | null;
  status: string;
  http_status: number;
  error_type: string | null;
  error_message: string | null;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated_cost: number | null;
  retry_count: number;
  failover_occurred: boolean;
  is_streaming: boolean;
  created_at: string;
  completed_at: string | null;
}

export interface AttemptItem {
  id: string;
  attempt_number: number;
  provider_id: string | null;
  provider_name: string | null;
  provider_key_id: string | null;
  provider_key_label: string | null;
  http_status: number | null;
  error_type: string | null;
  error_detail: string | null;
  latency_ms: number;
  created_at: string;
}

export interface RequestLogDetail extends RequestLogItem {
  request_payload: Record<string, unknown> | null;
  response_payload: Record<string, unknown> | null;
  attempts: AttemptItem[];
}

export interface GlobalSettings {
  log_request_content: boolean;
  gateway_max_retries: number;
  gateway_default_timeout_seconds: number;
  gateway_default_cooldown_seconds: number;
}
