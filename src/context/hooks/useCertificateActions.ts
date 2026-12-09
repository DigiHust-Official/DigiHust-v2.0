import React from 'react';
import { dbService } from '../../lib/dbService';
import { DEFAULT_SITE_CONTENT } from '../../services/mockData';
import {
  Certificate,
  CertificateTemplate,
  CertificateType,
  SecurityAuditLog,
  SiteContent,
  User,
  UserRoleTier,
} from '../../types';
import { newClientId } from '../contextUtils';
import type { ShowToastFn } from './useToast';

interface UseCertificateActionsParams {
  certificates: Certificate[];
  setCertificates: React.Dispatch<React.SetStateAction<Certificate[]>>;
  users: User[];
  siteContent: SiteContent;
  currentUser: User | null;
  currentTier: UserRoleTier;
  commitSiteContent: (change: (prev: SiteContent) => SiteContent) => SiteContent | null;
  persistSiteContent: (content: SiteContent) => boolean;
  recordAuditLog: (entry: Omit<SecurityAuditLog, 'id' | 'timestamp'>) => void;
  showToast: ShowToastFn;
}

export function useCertificateActions({
  certificates,
  setCertificates,
  users,
  siteContent,
  currentUser,
  currentTier,
  commitSiteContent,
  persistSiteContent,
  recordAuditLog,
  showToast,
}: UseCertificateActionsParams) {
  const certificateTemplates =
    siteContent?.certificateTemplates && siteContent.certificateTemplates.length > 0
      ? siteContent.certificateTemplates
      : DEFAULT_SITE_CONTENT.certificateTemplates || [];

  const defaultFallbackTemplate: CertificateTemplate = certificateTemplates[0] || {
    id: 'tpl-offer',
    name: 'Internship Offer Letter',
    type: 'offer_letter',
    documentTitle: 'Internship Offer Letter',
    badgeText: 'Official Verified Offer',
    defaultDuration: '45 Days (Remote)',
    introParagraph:
      'We are pleased to offer you a 45-day internship at DigiHust as a {{roleTitle}}. This period will serve as both a learning opportunity and a practical evaluation for potential inclusion in our core managed squads.',
    bulletPoints: [
      'Quality of work',
      'Meeting deadlines',
      'Communication & teamwork',
      'Problem-solving',
      'Ability to follow client requirements',
    ],
    revenueClause:
      "Successful interns may be selected for the DigiHust core team and assigned real client projects. Compensation will be project-based, with independent project contributors generally receiving 65–70% of the project budget, according to DigiHust's revenue-sharing policy.",
    closingParagraph:
      'This internship does not guarantee permanent placement. Continued collaboration will be based on performance, reliability, professionalism, and project requirements. We look forward to having you on board.',
    signatoryName: 'Mahad Abbas',
    signatoryTitle: 'Founder & CEO',
    watermarkText: 'DigiHust',
    contactEmail: 'contact@digihust.com',
    contactPhone: '+92 300 1234567',
    contactAddress: 'Islamabad / Global Remote Operations',
    createdAt: '2026-08-20',
  };

  const createCertificateTemplate = (
    templateData: Omit<CertificateTemplate, 'id' | 'createdAt'>
  ): CertificateTemplate => {
    const newTpl: CertificateTemplate = {
      ...templateData,
      id: newClientId('tpl'),
      createdAt: new Date().toISOString().split('T')[0],
    };

    const newContent = commitSiteContent((prev) => ({
      ...prev,
      certificateTemplates: [...(prev.certificateTemplates || certificateTemplates), newTpl],
    }));
    if (newContent) persistSiteContent(newContent);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CMS_UPDATED',
      details: `Created new certificate template: ${newTpl.name}`,
    });

    return newTpl;
  };

  const updateCertificateTemplate = (templateId: string, updates: Partial<CertificateTemplate>) => {
    const newContent = commitSiteContent((prev) => ({
      ...prev,
      certificateTemplates: (prev.certificateTemplates || certificateTemplates).map((t) =>
        t.id === templateId ? { ...t, ...updates } : t
      ),
    }));
    if (newContent) persistSiteContent(newContent);
  };

  const deleteCertificateTemplate = (templateId: string) => {
    const newContent = commitSiteContent((prev) => ({
      ...prev,
      certificateTemplates: (prev.certificateTemplates || certificateTemplates).filter((t) => t.id !== templateId),
    }));
    if (newContent) persistSiteContent(newContent);
  };

  const generateMemberCertificate = async (
    memberId: string,
    templateId?: string,
    overrides?: Partial<Certificate>
  ): Promise<Certificate | null> => {
    const member = users.find((u) => u.id === memberId);
    const template =
      certificateTemplates.find((t) => t.id === templateId) || certificateTemplates[0] || defaultFallbackTemplate;

    const certDraft: Omit<Certificate, 'id' | 'qrCodeUrl'> = {
      templateId: template?.id,
      memberId: member?.id || memberId,
      memberName: member?.name || overrides?.memberName || 'Specialist',
      memberDghId: member?.memberId || overrides?.memberDghId || 'DGH2600101',
      type: template?.type || overrides?.type || 'offer_letter',
      documentTitle: overrides?.documentTitle || template?.documentTitle || template?.name,
      roleTitle: overrides?.roleTitle || member?.title || 'Specialist',
      startDate: overrides?.startDate || new Date().toISOString().split('T')[0],
      endDate: overrides?.endDate,
      issuedDate: new Date().toISOString().split('T')[0],
      status: 'valid',
      clientName: overrides?.clientName || 'DigiHust Engineering Squad Core',
      projectDetails:
        overrides?.projectDetails ||
        'Assigned to enterprise trial milestones and client deliverables under managed SLA standards.',
      issuedBy: `${currentUser?.name || 'Management'}, ${currentUser?.roleTier?.toUpperCase() || 'Management'}`,
      durationText: overrides?.durationText || template?.defaultDuration || '45 Days (Remote)',
      stipendTerms: overrides?.stipendTerms || template?.revenueClause,
      evaluationCriteria: overrides?.evaluationCriteria || template?.bulletPoints,
      introParagraph: overrides?.introParagraph || template?.introParagraph,
      closingParagraph: overrides?.closingParagraph || template?.closingParagraph,
      signatoryName: overrides?.signatoryName || template?.signatoryName || 'Mahad Abbas',
      signatoryTitle: overrides?.signatoryTitle || template?.signatoryTitle || 'Founder & CEO',
      watermarkText: overrides?.watermarkText || template?.watermarkText || 'DigiHust',
      contactEmail: overrides?.contactEmail || template?.contactEmail || 'contact@digihust.com',
      contactPhone: overrides?.contactPhone || template?.contactPhone || '+92 300 1234567',
      contactAddress: overrides?.contactAddress || template?.contactAddress || 'Islamabad / Global Remote Operations',
      ...overrides,
    };

    const res = await dbService.insertCertificate(certDraft);
    if (!res.success || !res.certificate) {
      showToast(res.error || 'Failed to generate certificate.', 'error', 'Certificate Failed');
      return null;
    }

    const newCert = res.certificate;
    setCertificates((prev) => [newCert, ...prev]);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CERTIFICATE_ISSUED',
      targetId: newCert.memberId,
      targetName: newCert.memberName,
      details: `Generated ${newCert.documentTitle || newCert.type} for ${newCert.memberName} (${newCert.memberDghId}) with unique QR code.`,
    });

    return newCert;
  };

  const issueCertificate = async (
    certData: Omit<Certificate, 'id' | 'issuedDate' | 'status' | 'qrCodeUrl'>
  ): Promise<Certificate | null> => {
    const certDraft: Omit<Certificate, 'id' | 'qrCodeUrl'> = {
      ...certData,
      issuedDate: new Date().toISOString().split('T')[0],
      status: 'valid',
    };
    const res = await dbService.insertCertificate(certDraft);
    if (!res.success || !res.certificate) {
      showToast(res.error || 'Failed to issue certificate.', 'error', 'Certificate Failed');
      return null;
    }

    const newCert = res.certificate;
    setCertificates((prev) => [newCert, ...prev]);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CERTIFICATE_ISSUED',
      targetId: certData.memberId,
      targetName: certData.memberName,
      details: `Issued ${certData.type.replace('_', ' ')} to ${certData.memberName} (${certData.memberDghId}) for ${certData.clientName}.`,
    });

    return newCert;
  };

  const saveCertificateChange = (certId: string, change: (c: Certificate) => Certificate) => {
    const current = certificates.find((c) => c.id === certId);
    if (!current) return;
    const updated = change(current);
    setCertificates((prev) => prev.map((c) => (c.id === certId ? updated : c)));
    dbService.updateCertificate(updated);
  };

  const revokeCertificate = (certId: string, reason?: string) => {
    saveCertificateChange(certId, (c) => ({
      ...c,
      status: 'revoked' as const,
      revocationReason: reason || 'Revoked by Executive Management',
    }));
    const cert = certificates.find((c) => c.id === certId);
    if (cert) {
      recordAuditLog({
        actorId: currentUser?.id || '',
        actorName: currentUser?.name || 'System',
        actorRole: currentTier,
        action: 'CERTIFICATE_REVOKED',
        targetId: cert.memberId,
        targetName: cert.memberName,
        details: `Revoked certificate ${certId}. Reason: ${reason || 'Executive discretion'}`,
      });
    }
  };

  const restoreCertificate = (certId: string) => {
    saveCertificateChange(certId, (c) => ({ ...c, status: 'valid' as const, revocationReason: undefined }));
  };

  const attachMemberDriveDocument = async (
    memberUserId: string,
    data: {
      type: CertificateType;
      documentTitle: string;
      driveUrl: string;
      isLocked?: boolean;
      isHidden?: boolean;
      durationText?: string;
      notes?: string;
    }
  ): Promise<Certificate | null> => {
    const member = users.find((u) => u.id === memberUserId);

    const docDraft: Omit<Certificate, 'id' | 'qrCodeUrl'> = {
      memberId: member?.id || memberUserId,
      memberName: member?.name || 'Specialist',
      memberDghId: member?.memberId || 'DGH2600001',
      type: data.type,
      documentTitle: data.documentTitle,
      roleTitle: member?.title || 'Specialist',
      issuedDate: new Date().toISOString().split('T')[0],
      status: 'valid',
      isLocked: data.isLocked ?? true,
      isHidden: Boolean(data.isHidden),
      releasedAt: data.isLocked === false ? new Date().toISOString() : undefined,
      driveUrl: data.driveUrl,
      durationText: data.durationText || '45 Days (Remote)',
      notes: data.notes,
      clientName: 'DigiHust Operations & Client Delivery Core',
      projectDetails: 'Official credential document verified by DigiHust Executive Management.',
      issuedBy: `${currentUser?.name || 'Management'}, ${currentUser?.roleTier?.toUpperCase() || 'Management'}`,
    };

    const res = await dbService.insertCertificate(docDraft);
    if (!res.success || !res.certificate) {
      showToast(res.error || 'Failed to attach credential document.', 'error', 'Attach Failed');
      return null;
    }

    const newDoc = res.certificate;
    setCertificates((prev) => [newDoc, ...prev]);

    recordAuditLog({
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'System',
      actorRole: currentTier,
      action: 'CERTIFICATE_ISSUED',
      targetId: newDoc.memberId,
      targetName: newDoc.memberName,
      details: `Attached ${newDoc.documentTitle} (${newDoc.isLocked ? (newDoc.isHidden ? 'Locked & Hidden' : 'Locked & Visible') : 'Released'}) for ${newDoc.memberName}.`,
    });
    showToast(`${newDoc.documentTitle} linked for ${newDoc.memberName}.`, 'success', 'Credential Attached');

    return newDoc;
  };

  const toggleCertificateLock = (certId: string, isLocked: boolean) => {
    saveCertificateChange(certId, (c) => ({
      ...c,
      isLocked,
      releasedAt: !isLocked ? c.releasedAt || new Date().toISOString() : undefined,
    }));

    const cert = certificates.find((c) => c.id === certId);
    if (cert) {
      recordAuditLog({
        actorId: currentUser?.id || '',
        actorName: currentUser?.name || 'System',
        actorRole: currentTier,
        action: isLocked ? 'CERTIFICATE_REVOKED' : 'CMS_UPDATED',
        targetId: cert.memberId,
        targetName: cert.memberName,
        details: `${isLocked ? 'Locked / Held' : 'Released to Portal'} document ${cert.documentTitle || cert.type} for ${cert.memberName}.`,
      });
      showToast(
        `${cert.documentTitle || 'Document'} is now ${isLocked ? 'Locked' : 'Released to Portal'}.`,
        isLocked ? 'info' : 'success'
      );
    }
  };

  const toggleCertificateHidden = (certId: string, isHidden: boolean) => {
    saveCertificateChange(certId, (c) => ({ ...c, isHidden }));

    const cert = certificates.find((c) => c.id === certId);
    if (cert) {
      recordAuditLog({
        actorId: currentUser?.id || '',
        actorName: currentUser?.name || 'System',
        actorRole: currentTier,
        action: 'CMS_UPDATED',
        targetId: cert.memberId,
        targetName: cert.memberName,
        details: `Visibility set to ${isHidden ? 'Completely Hidden' : 'Visible in Portal'} for ${cert.documentTitle || cert.type}.`,
      });
      showToast(
        `${cert.documentTitle || 'Document'} is now ${isHidden ? 'Completely Hidden from Member' : 'Visible in Member Portal'}.`,
        'info'
      );
    }
  };

  const updateCertificateDriveUrl = (
    certId: string,
    driveUrl: string,
    documentTitle?: string,
    isLocked?: boolean,
    isHidden?: boolean
  ) => {
    saveCertificateChange(certId, (c) => ({
      ...c,
      driveUrl,
      documentTitle: documentTitle || c.documentTitle,
      isLocked: isLocked !== undefined ? isLocked : c.isLocked,
      isHidden: isHidden !== undefined ? isHidden : c.isHidden,
    }));
    showToast('Document updated and synced to cloud.', 'success');
  };

  const deleteCertificate = (certId: string) => {
    setCertificates((prev) => prev.filter((c) => c.id !== certId));
    dbService.deleteCertificate(certId);
    showToast('Certificate removed from registry.', 'info', 'Certificate Deleted');
  };

  return {
    certificateTemplates,
    createCertificateTemplate,
    updateCertificateTemplate,
    deleteCertificateTemplate,
    generateMemberCertificate,
    issueCertificate,
    revokeCertificate,
    restoreCertificate,
    attachMemberDriveDocument,
    toggleCertificateLock,
    toggleCertificateHidden,
    updateCertificateDriveUrl,
    deleteCertificate,
  };
}
