import { z } from 'zod';

export const roleSchema = z.enum(['OWNER', 'ADMIN', 'SITE_MANAGER', 'SUPERVISOR', 'TECHNICIAN', 'VIEWER']);
export const registerOrganizationSchema = z.object({
  organizationName: z.string().trim().min(2).max(120),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
}).strict();
export const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1) }).strict();
export const siteSchema = z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().min(2).max(16).regex(/^[A-Za-z0-9-]+$/) }).strict();
export const assetCategorySchema = z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().min(1).max(24).regex(/^[A-Za-z0-9-]+$/) }).strict();
export const createAssetSchema = z.object({ siteCode: z.string().trim().min(2).max(16), name: z.string().trim().min(1).max(120), description: z.string().trim().max(2000).optional(), categoryId: z.string().uuid().optional() }).strict();
export const updateAssetSchema = z.object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().trim().max(2000).nullable().optional(), categoryId: z.string().uuid().nullable().optional() }).strict().refine((value) => Object.keys(value).length > 0);
export const workflowSettingsSchema = z.object({
  acceptTimeoutSeconds: z.number().int().min(1).max(86400).optional(),
  requirePhoto: z.boolean().optional(), requireSupervisorClose: z.boolean().optional(),
  etaOverrunAlerts: z.boolean().optional(), crossSiteFallback: z.boolean().optional(),
  ownerApprovalRequired: z.boolean().optional(), ownerApprovalThreshold: z.number().int().min(0).max(100).optional(),
  customLabels: z.record(z.string().trim().min(1).max(80)).optional(),
}).strict();
export const siteWorkflowSettingsSchema = z.object({
  acceptTimeoutSeconds: z.number().int().min(1).max(86400).nullable().optional(),
  requirePhoto: z.boolean().nullable().optional(), requireSupervisorClose: z.boolean().nullable().optional(),
  etaOverrunAlerts: z.boolean().nullable().optional(), crossSiteFallback: z.boolean().nullable().optional(),
  ownerApprovalRequired: z.boolean().nullable().optional(), ownerApprovalThreshold: z.number().int().min(0).max(100).nullable().optional(),
  customLabels: z.record(z.string().trim().min(1).max(80)).nullable().optional(),
}).strict();
export const prioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']);
export const createTicketSchema = z.object({ assetId: z.string().uuid(), description: z.string().trim().min(5).max(5000), priority: prioritySchema.default('NORMAL'), technicianIds: z.preprocess((value) => { if (typeof value !== 'string') return value; try { return JSON.parse(value); } catch { return value; } }, z.array(z.string().uuid()).max(50).default([])) }).strict();
export const diagnosisSchema = z.object({ diagnosis: z.string().trim().min(3).max(5000), etaMinutes: z.number().int().min(1).max(10080) }).strict();
export const etaSchema = z.object({ etaMinutes: z.number().int().min(1).max(10080), reason: z.string().trim().min(5).max(2000) }).strict();
export const resolveTicketSchema = z.object({ resolution: z.string().trim().min(5).max(5000) }).strict();
export const commentSchema = z.object({ body: z.string().trim().min(1).max(4000) }).strict();
export const ticketListQuerySchema = z.object({
  siteCode: z.string().trim().min(2).max(16).optional(),
  assetId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  minRepairMinutes: z.coerce.number().min(0).max(1_000_000).optional(),
  maxRepairMinutes: z.coerce.number().min(0).max(1_000_000).optional(),
  status: z.enum(['RAISED', 'ACCEPTED', 'REPAIR_IN_PROGRESS', 'RESOLVED_BY_TECH', 'CLOSED']).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();
export type Role = z.infer<typeof roleSchema>;
export type WorkflowSettings = {
  acceptTimeoutSeconds: number; requirePhoto: boolean; requireSupervisorClose: boolean;
  etaOverrunAlerts: boolean; crossSiteFallback: boolean; ownerApprovalRequired: boolean;
  ownerApprovalThreshold: number; customLabels: Record<string, string>;
};
export type SiteWorkflowOverrides = { [K in keyof WorkflowSettings]?: WorkflowSettings[K] | null };
export const systemWorkflowDefaults: WorkflowSettings = {
  acceptTimeoutSeconds: 60, requirePhoto: true, requireSupervisorClose: true,
  etaOverrunAlerts: true, crossSiteFallback: false, ownerApprovalRequired: true,
  ownerApprovalThreshold: 1, customLabels: {},
};
export function resolveWorkflowSettings(site: SiteWorkflowOverrides | null, organization: Partial<WorkflowSettings> | null): WorkflowSettings {
  return {
    acceptTimeoutSeconds: site?.acceptTimeoutSeconds ?? organization?.acceptTimeoutSeconds ?? systemWorkflowDefaults.acceptTimeoutSeconds,
    requirePhoto: site?.requirePhoto ?? organization?.requirePhoto ?? systemWorkflowDefaults.requirePhoto,
    requireSupervisorClose: site?.requireSupervisorClose ?? organization?.requireSupervisorClose ?? systemWorkflowDefaults.requireSupervisorClose,
    etaOverrunAlerts: site?.etaOverrunAlerts ?? organization?.etaOverrunAlerts ?? systemWorkflowDefaults.etaOverrunAlerts,
    crossSiteFallback: site?.crossSiteFallback ?? organization?.crossSiteFallback ?? systemWorkflowDefaults.crossSiteFallback,
    ownerApprovalRequired: site?.ownerApprovalRequired ?? organization?.ownerApprovalRequired ?? systemWorkflowDefaults.ownerApprovalRequired,
    ownerApprovalThreshold: site?.ownerApprovalThreshold ?? organization?.ownerApprovalThreshold ?? systemWorkflowDefaults.ownerApprovalThreshold,
    customLabels: site?.customLabels ?? organization?.customLabels ?? systemWorkflowDefaults.customLabels,
  };
}
