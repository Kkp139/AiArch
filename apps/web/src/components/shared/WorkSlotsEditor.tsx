import React from 'react';
import { Plus, Trash2, Clock } from 'lucide-react';
import {
  WorkUpdateSlot,
  buildSlotLabel,
  getSlotReminderSummary,
} from '../../utils/workSlots';

interface WorkSlotsEditorProps {
  slots: WorkUpdateSlot[];
  onChange: (nextSlots: WorkUpdateSlot[]) => void;
  disabled?: boolean;
}

export const WorkSlotsEditor: React.FC<WorkSlotsEditorProps> = ({
  slots,
  onChange,
  disabled = false,
}) => {
  const handleTimeChange = (index: number, field: 'startTime' | 'endTime', value: string) => {
    const updated = slots.map((slot, idx) => {
      if (idx !== index) return slot;
      const nextStart = field === 'startTime' ? value : slot.startTime;
      const nextEnd = field === 'endTime' ? value : slot.endTime;
      return {
        ...slot,
        startTime: nextStart,
        endTime: nextEnd,
        label: buildSlotLabel(nextStart, nextEnd),
      };
    });
    onChange(updated);
  };

  const handleAddSlot = () => {
    const newIdx = slots.length + 1;
    const startTime = '10:30';
    const endTime = '13:30';
    onChange([
      ...slots,
      {
        id: `slot-${Date.now()}-${newIdx}`,
        label: buildSlotLabel(startTime, endTime),
        startTime,
        endTime,
      },
    ]);
  };

  const handleRemoveSlot = (index: number) => {
    if (slots.length <= 1) return;
    onChange(slots.filter((_, idx) => idx !== index));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#1F1B16' }}>
            Daily Work Update Slots ({slots.length})
          </div>
          <div style={{ fontSize: '11px', color: '#6E6962' }}>
            Staff must submit all configured slots before Clock-Out. Reminders trigger 30m &amp; 10m before each slot ends.
          </div>
        </div>
        <button
          type="button"
          disabled={disabled || slots.length >= 10}
          onClick={handleAddSlot}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '7px 12px',
            borderRadius: '8px',
            border: '1px solid #BF935A',
            background: '#FFFDF9',
            color: '#6E4C22',
            fontSize: '12px',
            fontWeight: 700,
            cursor: disabled || slots.length >= 10 ? 'not-allowed' : 'pointer',
            flexShrink: 0,
          }}
        >
          <Plus size={14} />
          <span>Add Slot</span>
        </button>
      </div>

      {slots.map((slot, idx) => {
        const reminders = getSlotReminderSummary(slot.endTime);
        return (
          <div
            key={slot.id || idx}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid #E6E0D6',
              background: '#FAF7F2',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#352618' }}>
                <Clock size={13} color="#BF935A" />
                Slot {idx + 1}: {slot.label}
              </span>
              <button
                type="button"
                disabled={disabled || slots.length <= 1}
                onClick={() => handleRemoveSlot(idx)}
                aria-label={`Remove slot ${idx + 1}`}
                title={slots.length <= 1 ? 'At least 1 slot is required' : 'Remove slot'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '5px 8px',
                  borderRadius: '6px',
                  border: '1px solid #E5D6D2',
                  background: '#FFFFFF',
                  color: slots.length <= 1 ? '#B8B2AA' : '#9B2C2C',
                  cursor: disabled || slots.length <= 1 ? 'not-allowed' : 'pointer',
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label
                  htmlFor={`slot-start-${idx}`}
                  style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#5A554E', marginBottom: '3px' }}
                >
                  Start Time
                </label>
                <input
                  id={`slot-start-${idx}`}
                  type="time"
                  disabled={disabled}
                  value={slot.startTime}
                  onChange={(e) => handleTimeChange(idx, 'startTime', e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 9px',
                    borderRadius: '8px',
                    border: '1px solid #D8D1C7',
                    fontSize: '13px',
                    background: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <div>
                <label
                  htmlFor={`slot-end-${idx}`}
                  style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#5A554E', marginBottom: '3px' }}
                >
                  End Time
                </label>
                <input
                  id={`slot-end-${idx}`}
                  type="time"
                  disabled={disabled}
                  value={slot.endTime}
                  onChange={(e) => handleTimeChange(idx, 'endTime', e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 9px',
                    borderRadius: '8px',
                    border: '1px solid #D8D1C7',
                    fontSize: '13px',
                    background: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            {reminders && (
              <div style={{ fontSize: '11px', color: '#785A34', fontWeight: 600 }}>
                Auto-reminders (IST): {reminders}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
