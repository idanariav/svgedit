export default {
  name: 'Perspective grid',
  buttons: [
    {
      title: 'Perspective grid: drag the vanishing points and handles; drag an object on a plane to move it within it'
    }
  ],
  plane_left: 'Left wall',
  plane_right: 'Right wall',
  plane_front: 'Front wall',
  plane_side: 'Side wall',
  plane_ground: 'Floor',
  plane_none: 'Flat',
  planeTitle: 'Where new shapes are drawn',
  snap: 'Snap',
  snapTitle: 'Snap to the gridlines',
  hide: 'Hide grid',
  kind: 'Type',
  kind1: '1-point',
  kind2: '2-point',
  cell: 'Cell',
  horizon: 'Horizon',
  vpLeft: 'Left VP x',
  vpRight: 'Right VP x',
  vp: 'VP x',
  distance: 'Depth',
  distanceTitle: 'Viewing distance: smaller foreshortens faster',
  extent: 'Width',
  height: 'Height',
  reset: 'Reset',
  remove: 'Remove grid',
  attach: 'Put on plane',
  release: 'Release',
  commands: {
    toggle: 'Show / hide perspective grid',
    plane_left: 'Perspective: draw on the left (front) wall',
    plane_right: 'Perspective: draw on the right (side) wall',
    plane_ground: 'Perspective: draw on the floor',
    plane_none: 'Perspective: draw flat',
    attach: 'Put on perspective plane',
    release: 'Release from perspective',
    remove: 'Remove perspective grid'
  },
  undo: {
    create: 'Create perspective grid',
    edit: 'Edit perspective grid',
    remove: 'Remove perspective grid',
    move: 'Move in perspective',
    copy: 'Copy in perspective',
    attach: 'Put on perspective plane',
    release: 'Release from perspective'
  },
  noGrid: 'No perspective grid',
  noPlane: 'Choose a wall or the floor first',
  noSelection: 'Select a shape or group',
  noAttached: 'Nothing selected is on a plane',
  refusedHorizon: 'That reaches beyond the horizon of the plane',
  refusedKind: 'Text and images cannot be put in perspective'
}
