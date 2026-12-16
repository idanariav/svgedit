export default {
  name: 'Shape builder',
  title: 'Shape builder (click a region to merge, Alt+click to delete, drag to pick several)',
  hint: 'Click a region to merge · drag to pick several · Alt+click to delete',
  picked: '{{count}} picked',
  straight: 'Straight line',
  straightTitle: 'A drag picks the regions the straight line from where it began crosses, not the ones the pointer passed over',
  closeOpen: 'Close filled open paths',
  closeOpenTitle: 'A filled open path bounds a region as if a line closed it. Off: it cuts the regions it crosses, as a line does',
  gap: 'Gap detection',
  gapTitle: 'Close the loose end of an open path onto the nearest edge within the gap length, so a nearly closed outline bounds a region',
  gapLength: 'Gap length',
  gapLengthTitle: 'The largest gap to close, in drawing units'
}
