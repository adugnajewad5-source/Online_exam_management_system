import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  type ApiSuccess,
  type CreateQuestionBankItemDto,
  type QuestionBankImportPreviewResponseDto,
  type QuestionBankImportConfirmResponseDto,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';

export interface QuestionBankImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (summary: string) => void;
  availableCourses: Array<{ id: string; code: string; title: string }>;
  defaultCourseId?: string;
}

export function QuestionBankImportModal({
  isOpen,
  onClose,
  onSuccess,
  availableCourses,
  defaultCourseId,
}: QuestionBankImportModalProps): React.JSX.Element | null {
  const [targetCourseId, setTargetCourseId] = useState<string>(
    defaultCourseId || availableCourses[0]?.id || '',
  );

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileFormat, setFileFormat] = useState<'csv' | 'json'>('csv');

  // Step state: 'select' -> 'preview' -> 'done'
  const [step, setStep] = useState<'select' | 'preview' | 'done'>('select');

  // Preview data
  const [previewData, setPreviewData] = useState<QuestionBankImportPreviewResponseDto | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Confirm data
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmResult, setConfirmResult] = useState<QuestionBankImportConfirmResponseDto | null>(null);

  // Template downloading state
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState<'csv' | 'json' | null>(null);

  // Reset when opened
  useEffect(() => {
    if (isOpen) {
      setTargetCourseId(defaultCourseId || availableCourses[0]?.id || '');
      setSelectedFile(null);
      setFileFormat('csv');
      setStep('select');
      setPreviewData(null);
      setIsPreviewing(false);
      setPreviewError(null);
      setIsConfirming(false);
      setConfirmError(null);
      setConfirmResult(null);
      setIsDownloadingTemplate(null);
    }
  }, [isOpen, defaultCourseId, availableCourses]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen || isPreviewing || isConfirming) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPreviewing, isConfirming, onClose]);

  if (!isOpen) return null;

  // Template download handler
  const handleDownloadTemplate = async (format: 'csv' | 'json') => {
    setIsDownloadingTemplate(format);
    try {
      const response = await apiClient.get(`/question-bank/templates/${format}`, {
        responseType: 'blob',
      });
      const mime = format === 'json' ? 'application/json' : 'text/csv';
      const blob = new Blob([response.data], { type: mime });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `question-bank-template.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setPreviewError(`Failed to download ${format.toUpperCase()} template.`);
    } finally {
      setIsDownloadingTemplate(null);
    }
  };

  // File selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setPreviewError(null);
      if (file.name.toLowerCase().endsWith('.json')) {
        setFileFormat('json');
      } else {
        setFileFormat('csv');
      }
    }
  };

  // Preview & Validate
  const handleValidatePreview = async () => {
    if (!selectedFile) {
      setPreviewError('Please choose a CSV or JSON file to upload.');
      return;
    }
    if (!targetCourseId) {
      setPreviewError('Please select a target course for the questions.');
      return;
    }

    setIsPreviewing(true);
    setPreviewError(null);

    try {
      const content = await selectedFile.text();
      const { data } = await apiClient.post<ApiSuccess<QuestionBankImportPreviewResponseDto>>(
        '/question-bank/import/preview',
        {
          courseId: targetCourseId,
          format: fileFormat,
          content,
        },
      );

      setPreviewData(data.data);
      setStep('preview');
    } catch (err: unknown) {
      let msg = 'Failed to validate questions file.';
      if (axios.isAxiosError(err)) {
        msg = err.response?.data?.error?.message || err.response?.data?.message || err.message;
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setPreviewError(msg);
    } finally {
      setIsPreviewing(false);
    }
  };

  // Confirm Import
  const handleConfirmImport = async () => {
    if (!previewData || !targetCourseId) return;

    // Filter valid questions
    const validQuestions: CreateQuestionBankItemDto[] = previewData.rows
      .filter((r) => r.status === 'valid' && r.question)
      .map((r) => r.question!);

    if (validQuestions.length === 0) {
      setConfirmError('No valid questions available to import.');
      return;
    }

    setIsConfirming(true);
    setConfirmError(null);

    try {
      const { data } = await apiClient.post<ApiSuccess<QuestionBankImportConfirmResponseDto>>(
        '/question-bank/import/confirm',
        {
          courseId: targetCourseId,
          questions: validQuestions,
        },
      );

      setConfirmResult(data.data);
      setStep('done');
    } catch (err: unknown) {
      let msg = 'Failed to commit question import.';
      if (axios.isAxiosError(err)) {
        msg = err.response?.data?.error?.message || err.response?.data?.message || err.message;
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setConfirmError(msg);
    } finally {
      setIsConfirming(false);
    }
  };

  // Finish
  const handleDone = () => {
    if (confirmResult) {
      const summary = `Import complete: ${confirmResult.importedCount} questions added, ${confirmResult.skippedCount} duplicates skipped.`;
      onSuccess(summary);
    }
    onClose();
  };

  const selectedCourse = availableCourses.find((c) => c.id === targetCourseId);

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(3px)',
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qb-import-title"
    >
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          width: '100%',
          maxWidth: '850px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#2563eb',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Question Bank Management
            </span>
            <h2
              id="qb-import-title"
              style={{
                fontSize: '18px',
                fontWeight: 700,
                color: '#0f172a',
                margin: '2px 0 0 0',
              }}
            >
              Bulk Import Questions (CSV / JSON)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPreviewing || isConfirming}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '20px',
              color: '#64748b',
              cursor: 'pointer',
              padding: '4px 8px',
              borderRadius: '6px',
            }}
            aria-label="Close dialog"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
          }}
        >
          {previewError && (
            <div
              style={{
                padding: '12px 16px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: '8px',
                color: '#b91c1c',
                fontSize: '13px',
              }}
              role="alert"
            >
              <strong>Error:</strong> {previewError}
            </div>
          )}

          {confirmError && (
            <div
              style={{
                padding: '12px 16px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: '8px',
                color: '#b91c1c',
                fontSize: '13px',
              }}
              role="alert"
            >
              <strong>Import Error:</strong> {confirmError}
            </div>
          )}

          {/* Target Course Selector */}
          <div>
            <label
              htmlFor="import-course-select"
              style={{
                display: 'block',
                fontSize: '13px',
                fontWeight: 600,
                color: '#334155',
                marginBottom: '6px',
              }}
            >
              Target Course:
            </label>
            {availableCourses.length > 1 ? (
              <select
                id="import-course-select"
                value={targetCourseId}
                onChange={(e) => setTargetCourseId(e.target.value)}
                disabled={step !== 'select' || isPreviewing}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  fontSize: '14px',
                  color: '#0f172a',
                }}
              >
                {availableCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            ) : (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: '6px',
                  backgroundColor: '#f1f5f9',
                  border: '1px solid #e2e8f0',
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#1e293b',
                }}
              >
                {selectedCourse ? `${selectedCourse.code} — ${selectedCourse.title}` : 'No course assigned'}
              </div>
            )}
          </div>

          {/* Template Download Section */}
          <div
            style={{
              padding: '14px 16px',
              backgroundColor: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#1e40af' }}>
                Need a pre-formatted template?
              </div>
              <div style={{ fontSize: '12px', color: '#3b82f6' }}>
                Includes sample rows covering MCQ Single, Multi, True/False, Short Answer, and Essay.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => handleDownloadTemplate('csv')}
                disabled={Boolean(isDownloadingTemplate)}
                style={{
                  padding: '6px 12px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #93c5fd',
                  borderRadius: '6px',
                  color: '#1d4ed8',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                📄 {isDownloadingTemplate === 'csv' ? 'Downloading…' : 'Download CSV Template'}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadTemplate('json')}
                disabled={Boolean(isDownloadingTemplate)}
                style={{
                  padding: '6px 12px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #93c5fd',
                  borderRadius: '6px',
                  color: '#1d4ed8',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                {'{ }'} {isDownloadingTemplate === 'json' ? 'Downloading…' : 'Download JSON Template'}
              </button>
            </div>
          </div>

          {/* STEP 1: File Selection */}
          {step === 'select' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label
                  htmlFor="qb-file-input"
                  style={{
                    display: 'block',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#334155',
                    marginBottom: '8px',
                  }}
                >
                  Select File (.csv or .json):
                </label>
                <input
                  id="qb-file-input"
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={handleFileChange}
                  style={{
                    display: 'block',
                    width: '100%',
                    padding: '10px',
                    border: '1px dashed #94a3b8',
                    borderRadius: '8px',
                    backgroundColor: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: '13px',
                  }}
                />
              </div>

              {selectedFile && (
                <div
                  style={{
                    padding: '12px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    fontSize: '13px',
                    color: '#334155',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <strong>File:</strong> {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>Format:</span>
                    <select
                      value={fileFormat}
                      onChange={(e) => setFileFormat(e.target.value as 'csv' | 'json')}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                      }}
                    >
                      <option value="csv">CSV</option>
                      <option value="json">JSON</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Preview & Validation Table */}
          {step === 'preview' && previewData && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Summary Stats */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    padding: '12px',
                    backgroundColor: '#f8fafc',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>TOTAL QUESTIONS</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>
                    {previewData.totalCount}
                  </div>
                </div>

                <div
                  style={{
                    padding: '12px',
                    backgroundColor: '#f0fdf4',
                    borderRadius: '8px',
                    border: '1px solid #bbf7d0',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#16a34a' }}>VALID (READY)</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#15803d' }}>
                    {previewData.validCount}
                  </div>
                </div>

                <div
                  style={{
                    padding: '12px',
                    backgroundColor: '#fefce8',
                    borderRadius: '8px',
                    border: '1px solid #fef08a',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#ca8a04' }}>DUPLICATES (SKIP)</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#a16207' }}>
                    {previewData.duplicateCount}
                  </div>
                </div>

                <div
                  style={{
                    padding: '12px',
                    backgroundColor: '#fef2f2',
                    borderRadius: '8px',
                    border: '1px solid #fecaca',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#dc2626' }}>INVALID (ERRORS)</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#b91c1c' }}>
                    {previewData.invalidCount}
                  </div>
                </div>
              </div>

              {/* Items Table */}
              <div
                style={{
                  maxHeight: '340px',
                  overflowY: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead style={{ backgroundColor: '#f8fafc', position: 'sticky', top: 0 }}>
                    <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                      <th style={{ padding: '8px 12px', width: '40px' }}>#</th>
                      <th style={{ padding: '8px 12px', width: '100px' }}>Status</th>
                      <th style={{ padding: '8px 12px', width: '120px' }}>Type</th>
                      <th style={{ padding: '8px 12px' }}>Prompt / Issues</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.rows.map((row) => {
                      let badgeBg = '#dcfce7';
                      let badgeColor = '#15803d';
                      let badgeText = 'VALID';

                      if (row.status === 'duplicate') {
                        badgeBg = '#fef9c3';
                        badgeColor = '#854d0e';
                        badgeText = 'DUPLICATE';
                      } else if (row.status === 'invalid') {
                        badgeBg = '#fee2e2';
                        badgeColor = '#991b1b';
                        badgeText = 'INVALID';
                      }

                      return (
                        <tr
                          key={row.rowNumber}
                          style={{
                            borderBottom: '1px solid #f1f5f9',
                            backgroundColor:
                              row.status === 'invalid'
                                ? '#fff5f5'
                                : row.status === 'duplicate'
                                  ? '#fffdf0'
                                  : 'transparent',
                          }}
                        >
                          <td style={{ padding: '8px 12px', color: '#64748b', fontWeight: 500 }}>
                            {row.rowNumber}
                          </td>
                          <td style={{ padding: '8px 12px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                fontSize: '11px',
                                fontWeight: 700,
                                backgroundColor: badgeBg,
                                color: badgeColor,
                              }}
                            >
                              {badgeText}
                            </span>
                          </td>
                          <td style={{ padding: '8px 12px', color: '#475569', fontSize: '12px' }}>
                            {row.type || 'Unknown'}
                            {row.defaultPoints !== undefined ? ` · ${row.defaultPoints} pt` : ''}
                          </td>
                          <td style={{ padding: '8px 12px' }}>
                            <div style={{ fontWeight: 500, color: '#1e293b' }}>
                              {row.prompt.length > 90 ? `${row.prompt.slice(0, 90)}…` : row.prompt}
                            </div>
                            {row.errors && row.errors.length > 0 && (
                              <div style={{ marginTop: '4px', color: '#dc2626', fontSize: '12px' }}>
                                {row.errors.map((e, idx) => (
                                  <div key={idx}>• {e}</div>
                                ))}
                              </div>
                            )}
                            {row.warnings && row.warnings.length > 0 && (
                              <div style={{ marginTop: '4px', color: '#b45309', fontSize: '12px' }}>
                                {row.warnings.map((w, idx) => (
                                  <div key={idx}>⚠ {w}</div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* STEP 3: Done Confirmation */}
          {step === 'done' && confirmResult && (
            <div
              style={{
                padding: '24px',
                backgroundColor: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '8px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '50%',
                  backgroundColor: '#22c55e',
                  color: '#ffffff',
                  fontSize: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                ✓
              </div>
              <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#14532d', margin: 0 }}>
                Import Completed Successfully!
              </h3>
              <div style={{ fontSize: '14px', color: '#166534' }}>
                <strong>{confirmResult.importedCount}</strong> questions were added to{' '}
                <strong>{selectedCourse?.code || 'the course'}</strong> question bank.
              </div>
              {confirmResult.skippedCount > 0 && (
                <div style={{ fontSize: '13px', color: '#854d0e' }}>
                  ⚠ {confirmResult.skippedCount} duplicate questions were automatically skipped.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '12px',
          }}
        >
          {step === 'select' && (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isPreviewing}
                style={{
                  padding: '8px 16px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleValidatePreview}
                disabled={!selectedFile || isPreviewing || !targetCourseId}
                style={{
                  padding: '8px 18px',
                  backgroundColor: !selectedFile || isPreviewing ? '#94a3b8' : '#2563eb',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: !selectedFile || isPreviewing ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {isPreviewing ? 'Validating Batch…' : '🔍 Preview & Validate'}
              </button>
            </>
          )}

          {step === 'preview' && (
            <>
              <button
                type="button"
                onClick={() => setStep('select')}
                disabled={isConfirming}
                style={{
                  padding: '8px 16px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                ← Choose Another File
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={!previewData || previewData.validCount === 0 || isConfirming}
                style={{
                  padding: '8px 18px',
                  backgroundColor:
                    !previewData || previewData.validCount === 0 || isConfirming ? '#94a3b8' : '#16a34a',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor:
                    !previewData || previewData.validCount === 0 || isConfirming ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {isConfirming
                  ? 'Importing Questions…'
                  : `Confirm Import (${previewData?.validCount ?? 0} Questions)`}
              </button>
            </>
          )}

          {step === 'done' && (
            <button
              type="button"
              onClick={handleDone}
              style={{
                padding: '8px 20px',
                backgroundColor: '#2563eb',
                border: 'none',
                borderRadius: '6px',
                color: '#ffffff',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
