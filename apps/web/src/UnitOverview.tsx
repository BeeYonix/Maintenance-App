import React from 'react';
import { compareMachinesByCode } from '@maintenance/api-client';

type Unit = { id: string; name: string; running: number; broken: number; underMaintenance: number; openTickets: number };
type Machine = { id: string; name: string; machineCode: string | null; site: { id: string } };
export type MonthlyDowntime = { months: { key: string; label: string; byUnit: Record<string, number>; byMachine: Record<string, number> }[]; serverTime: string };

function displayUnit(name: string) { return name.replace(/\bFactory\s*(?:No\s*)?(\d+)\b/gi, 'Unit $1'); }
function duration(minutes: number) { const rounded = Math.round(minutes); const hours = Math.floor(rounded / 60); const remainder = rounded % 60; return hours ? `${hours} h ${remainder} min` : `${remainder} min`; }

export function UnitOverview({ units, machines, downtime }: { units: Unit[]; machines: Machine[]; downtime?: MonthlyDowntime }) {
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const machinesByUnit = new Map(units.map((unit) => [unit.id, machines.filter((machine) => machine.site.id === unit.id).sort(compareMachinesByCode)]));
  const months = downtime?.months ?? [];
  const columns = [0, 1, 2];
  const unitDowntime = (monthIndex: number, unitId: string) => months[monthIndex]?.byUnit[unitId] ?? 0;
  const machineDowntime = (monthIndex: number, machineId: string) => months[monthIndex]?.byMachine[machineId] ?? 0;

  return <section className="owner-card owner-unit-card">
    <div className="owner-unit-heading"><div><h2>By unit</h2><p>Select a unit to see downtime for each machine.</p></div><div className="owner-unit-legend"><span><i className="owner-dot running" />Running</span><span><i className="owner-dot broken" />Broken</span><span><i className="owner-dot maintenance" />Maintenance</span></div></div>
    <div className="owner-unit-scroll"><div className="owner-unit-table">
      <div className="owner-unit-row owner-unit-row--head"><span>Unit</span><span>Running</span><span>Broken</span><span>Maintenance</span><span>Open tickets</span>{columns.map((index) => <span key={index}>{index === 0 ? 'Downtime this month' : `${months[index]?.label ?? 'Previous month'} downtime`}</span>)}</div>
      {units.map((unit, index) => {
        const expanded = expandedId === unit.id;
        const unitMachines = machinesByUnit.get(unit.id) ?? [];
        return <div key={unit.id} className="owner-unit-group">
          <button type="button" aria-expanded={expanded} aria-controls={`unit-machines-${unit.id}`} onClick={() => setExpandedId(expanded ? null : unit.id)} className={`owner-unit-row owner-unit-row--button ${unit.broken > 0 ? 'owner-unit-row--attention' : 'owner-unit-row--healthy'}`}>
            <span className="owner-unit-identity"><span className="owner-unit-number">{index + 1}</span><span><strong>{displayUnit(unit.name)}</strong><small>{unit.broken > 0 ? 'Needs attention' : unit.underMaintenance > 0 ? 'Under maintenance' : 'All running'} <span aria-hidden="true">{expanded ? '▴' : '▾'}</span></small></span></span>
            <strong className="owner-unit-count running">{unit.running}</strong><strong className={`owner-unit-count ${unit.broken ? 'broken' : 'quiet'}`}>{unit.broken}</strong><strong className={`owner-unit-count ${unit.underMaintenance ? 'maintenance' : 'quiet'}`}>{unit.underMaintenance}</strong><strong className={`owner-unit-count ${unit.openTickets ? 'tickets' : 'quiet'}`}>{unit.openTickets}</strong>{columns.map((index) => <strong key={index} className="owner-unit-downtime">{downtime ? duration(unitDowntime(index, unit.id)) : '—'}</strong>)}
          </button>
          {expanded && <div id={`unit-machines-${unit.id}`} className="owner-unit-machines"><div className="owner-unit-machine-head"><span>Machine</span>{columns.map((index) => <span key={index}>{index === 0 ? 'This month' : months[index]?.label ?? 'Previous month'}</span>)}</div>{unitMachines.length ? unitMachines.map((machine) => <div className="owner-unit-machine" key={machine.id}><span>{machine.machineCode && <small>{machine.machineCode} · </small>}{machine.name}</span>{columns.map((index) => <strong key={index}>{downtime ? duration(machineDowntime(index, machine.id)) : '—'}</strong>)}</div>) : <p>No machines in this unit.</p>}</div>}
        </div>;
      })}
    </div></div>
  </section>;
}
