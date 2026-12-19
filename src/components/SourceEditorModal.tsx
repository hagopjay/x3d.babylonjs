import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, RefreshCw, X } from 'lucide-react';

interface SourceEditorModalProps {
  open: boolean;
  sourceXml: string;
  onExportCanonical: (mode: 'ir' | 'walk') => { xml: string; version: string; nodeTypes: string[]; losses: string[] };
  onApplyXml: (xml: string) => void;
  onDownloadXml: (xml: string) => void;
  onClose: () => void;
}

export const SourceEditorModal: React.FC<SourceEditorModalProps> = ({
  open,
  sourceXml,
  onExportCanonical,
  onApplyXml,
  onDownloadXml,
  onClose,
}) => {
  const [text, setText] = useState(sourceXml);
  const [mode, setMode] = useState<'loaded' | 'ir' | 'walk'>('loaded');
  const [metaInfo, setMetaInfo] = useState<string>('');
  const [losses, setLosses] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setMode('loaded');
      setText(sourceXml);
      setLosses([]);
      setMetaInfo(`${sourceXml.split('\n').length} lines · ${(sourceXml.length / 1024).toFixed(1)} KB`);
    }
  }, [open, sourceXml]);

  if (!open) return null;

  const switchMode = (nextMode: 'loaded' | 'ir' | 'walk') => {
    setMode(nextMode);
    if (nextMode === 'loaded') {
      setText(sourceXml);
      setLosses([]);
      setMetaInfo(`${sourceXml.split('\n').length} lines · ${(sourceXml.length / 1024).toFixed(1)} KB`);
    } else {
      const res = onExportCanonical(nextMode);
      setText(res.xml);
      setLosses(res.losses || []);
      setMetaInfo(
        `X3D ${res.version} · ${res.nodeTypes.length} node types · ${res.losses.length} walker notes`,
      );
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong style={{ fontSize: 13 }}>X3D Source &amp; Canonical Writer 4.1</strong>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--accent)' }}>
              {metaInfo}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`tool-chip ${mode === 'loaded' ? 'active' : ''}`}
              onClick={() => switchMode('loaded')}
            >
              Active Buffer
            </button>
            <button
              className={`tool-chip ${mode === 'ir' ? 'gold active' : ''}`}
              onClick={() => switchMode('ir')}
            >
              X3DWriter 4.1 (IR)
            </button>
            <button
              className={`tool-chip ${mode === 'walk' ? 'emerald active' : ''}`}
              onClick={() => switchMode('walk')}
              title="Extract X3D directly from the live BABYLON.Scene via walkBabylon (engine state only)"
            >
              walkBabylon (Scene)
            </button>
            <button className="tool-chip" onClick={onClose} style={{ padding: '0 6px' }}>
              <X size={13} />
            </button>
          </div>
        </div>

        <div className="modal-scroll" style={{ padding: 0 }}>
          {losses.length > 0 && (
            <div style={{ padding: '6px 14px', background: 'rgba(251, 191, 36, 0.08)', borderBottom: '1px solid var(--border)', fontSize: 10.5, color: '#fde68a' }}>
              <strong>Walker Notes:</strong> {losses.slice(0, 4).join(' · ')}{losses.length > 4 ? ` (+${losses.length - 4} more)` : ''}
            </div>
          )}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            style={{
              width: '100%',
              height: '58vh',
              background: '#080b10',
              color: '#cbd5e1',
              border: 'none',
              padding: '12px 14px',
              fontFamily: 'var(--font-mono)',
              fontSize: 11.5,
              lineHeight: 1.5,
              resize: 'none',
              outline: 'none',
            }}
          />
        </div>

        <div className="modal-ftr">
          <button
            className="btn-secondary"
            onClick={() => {
              navigator.clipboard?.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={12} style={{ verticalAlign: -2 }} /> : <Copy size={12} style={{ verticalAlign: -2 }} />} Copy XML
          </button>
          <button className="btn-secondary" onClick={() => onDownloadXml(text)}>
            <Download size={12} style={{ verticalAlign: -2 }} /> Download .x3d
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              onApplyXml(text);
              onClose();
            }}
          >
            <RefreshCw size={12} style={{ verticalAlign: -2 }} /> Apply &amp; Reload Scene
          </button>
        </div>
      </div>
    </div>
  );
};
