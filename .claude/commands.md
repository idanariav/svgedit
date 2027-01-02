# Commands

> **Generated** from `editor.commands.list({ includeHidden: true })` by `tests/e2e/commands-doc.spec.js`
> (`UPDATE_COMMANDS_DOC=1 npx playwright test tests/e2e/commands-doc.spec.js` rewrites it; the plain e2e run fails
> when it is stale). Every user-visible action is a command with a stable id: never rename one, hotkey overrides
> and favorites store them. Keys are the defaults, in the registry's authoring form (`mod` = Ctrl / Cmd).
> *dialog* = opens a dialog / file picker / prompt; *hidden* = not listed in palettes and the shortcut manager.

## Align

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `align_bottom` | Align Bottom |  |  |  |
| `align_center` | Align Center |  |  |  |
| `align_left` | Align Left |  |  |  |
| `align_middle` | Align Middle |  |  |  |
| `align_right` | Align Right |  |  |  |
| `align_top` | Align Top |  |  |  |
| `distribute_bottom` | Distribute Bottom Edges |  |  |  |
| `distribute_hcenter` | Distribute Horizontal Centres |  |  |  |
| `distribute_horizontal` | Distribute Horizontally |  |  |  |
| `distribute_left` | Distribute Left Edges |  |  |  |
| `distribute_right` | Distribute Right Edges |  |  |  |
| `distribute_space_h` | Distribute Horizontal Spacing |  |  |  |
| `distribute_space_v` | Distribute Vertical Spacing |  |  |  |
| `distribute_top` | Distribute Top Edges |  |  |  |
| `distribute_vcenter` | Distribute Vertical Centres |  |  |  |
| `distribute_vertical` | Distribute Vertically |  |  |  |

## Appearance

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `appearance_add_fill` | Add fill |  | `paint: string`<br>`opacity: number 0..1`<br>`blend: "normal" \| "darken" \| "multiply" \| "color-burn" \| "lighten" \| "screen" \| "color-dodge" \| "overlay" \| "soft-light" \| "hard-light" \| "difference" \| "exclusion" \| "hue" \| "saturation" \| "color" \| "luminosity"` |  |
| `appearance_add_stroke` | Add stroke |  | `paint: string`<br>`width: number 0..999`<br>`opacity: number 0..1`<br>`blend: "normal" \| "darken" \| "multiply" \| "color-burn" \| "lighten" \| "screen" \| "color-dodge" \| "overlay" \| "soft-light" \| "hard-light" \| "difference" \| "exclusion" \| "hue" \| "saturation" \| "color" \| "luminosity"`<br>`align: "center" \| "inside" \| "outside"` |  |
| `appearance_layer_duplicate` | Duplicate paint layer |  | `id!: string` |  |
| `appearance_layer_move` | Move paint layer |  | `id!: string`<br>`dir: "under" \| "over" = "over"` |  |
| `appearance_layer_remove` | Remove paint layer |  | `id!: string` |  |
| `appearance_layer_set` | Change paint layer |  | `id!: string`<br>`paint: string`<br>`width: number 0..999`<br>`opacity: number 0..1`<br>`blend: "normal" \| "darken" \| "multiply" \| "color-burn" \| "lighten" \| "screen" \| "color-dodge" \| "overlay" \| "soft-light" \| "hard-light" \| "difference" \| "exclusion" \| "hue" \| "saturation" \| "color" \| "luminosity"`<br>`align: "center" \| "inside" \| "outside"`<br>`visible: boolean` |  |
| `appearance_outline_stroke` | Outline stroke |  |  |  |
| `appearance_release` | Release paint layers |  |  |  |
| `appearance_stroke_align` | Align stroke |  | `align: "center" \| "inside" \| "outside" = "inside"` |  |
| `appearance_stroke_blend` | Stroke blend mode |  | `mode: "normal" \| "darken" \| "multiply" \| "color-burn" \| "lighten" \| "screen" \| "color-dodge" \| "overlay" \| "soft-light" \| "hard-light" \| "difference" \| "exclusion" \| "hue" \| "saturation" \| "color" \| "luminosity" = "multiply"` |  |
| `swatch_apply` | Apply swatch |  | `slot!: string`<br>`prop: "fill" \| "stroke" = "fill"` |  |

## Arrange

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `lower` | Send Backward | `meta+[` |  |  |
| `move_to_back` | Send to Back |  |  |  |
| `move_to_front` | Bring to Front |  |  |  |
| `object_send_to_current_layer` | Send to Current Layer |  |  |  |
| `raise` | Bring Forward | `meta+]` |  |  |
| `switch_zorder` | Switch Layers |  |  |  |

## Boolean

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `bool_crop` | Crop |  |  |  |
| `bool_divide` | Divide |  |  |  |
| `bool_exclude` | Exclude |  |  |  |
| `bool_intersect` | Intersect |  |  |  |
| `bool_merge` | Merge |  |  |  |
| `bool_minus_back` | Minus Back |  |  |  |
| `bool_subtract` | Subtract |  |  |  |
| `bool_trim` | Trim |  |  |  |
| `bool_union` | Union |  |  |  |

## Canvas

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `canvas_apply_layout` | Apply canvas layout |  | `name!: ` |  |
| `canvas_delete_layout` | Delete canvas layout |  | `name!: ` |  |
| `canvas_fit_content` | Fit canvas to content |  |  |  |
| `canvas_save_layout` | Save canvas as layout |  | `name!: string` |  |
| `canvas_set_background` | Set canvas background colour |  | `color!: string` |  |
| `canvas_set_size` | Set canvas size |  | `width!: number 1..20000`<br>`height!: number 1..20000` |  |

## Clone

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `clone_down` | Clone down (1px) | `alt+arrowdown` |  |  |
| `clone_down_big` | Clone down (10px) | `alt+shift+arrowdown` |  |  |
| `clone_left` | Clone left (1px) | `alt+arrowleft` |  |  |
| `clone_left_big` | Clone left (10px) | `alt+shift+arrowleft` |  |  |
| `clone_right` | Clone right (1px) | `alt+arrowright` |  |  |
| `clone_right_big` | Clone right (10px) | `alt+shift+arrowright` |  |  |
| `clone_up` | Clone up (1px) | `alt+arrowup` |  |  |
| `clone_up_big` | Clone up (10px) | `alt+shift+arrowup` |  |  |
| `transform_again` | Transform again | `meta+d` |  |  |

## Edit

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `add_to_shape_library` | Add to shape library |  |  |  |
| `copy` | Copy | `meta+c` |  |  |
| `cut` | Cut | `meta+x` |  |  |
| `delete_selected` | Delete selection | `delete` `backspace` |  |  |
| `flip_horizontal` | Flip horizontally | `shift+h` |  |  |
| `flip_vertical` | Flip vertically | `shift+v` |  |  |
| `history_jump` | Go back |  | `index!: number 0..` | hidden |
| `history_show` | History |  |  |  |
| `object_hide_selection` | Hide Selection | `meta+3` |  |  |
| `object_lock_selection` | Lock Selection | `meta+2` |  |  |
| `object_show_all` | Show All | `alt+meta+3` | `scope: "auto" \| "document" \| "group" = "auto"` |  |
| `object_unlock_all` | Unlock All | `alt+meta+2` | `scope: "auto" \| "document" \| "group" = "auto"` |  |
| `paste` | Paste |  | `text: string`<br>`at: "center" \| "pointer" = "center"` |  |
| `paste_in_back` | Paste in Back |  |  |  |
| `paste_in_front` | Paste in Front |  |  |  |
| `paste_in_place` | Paste in Place |  |  |  |
| `tool_clone` | Duplicate Element(s) | `d` |  |  |
| `tool_clone_multi` | Duplicate Element(s) |  |  | hidden |
| `tool_delete` | Delete Element(s) |  |  |  |
| `tool_delete_multi` | Delete Element(s) |  |  | hidden |
| `tool_recolor` | Recolor artwork: change the colours of the selection |  |  | dialog |
| `tool_redo` | Redo | `meta+y` |  |  |
| `tool_undo` | Undo | `meta+z` |  |  |
| `transparency_blend_mode` | Blend mode |  | `mode: "normal" \| "darken" \| "multiply" \| "color-burn" \| "lighten" \| "screen" \| "color-dodge" \| "overlay" \| "soft-light" \| "hard-light" \| "difference" \| "exclusion" \| "hue" \| "saturation" \| "color" \| "luminosity" = "multiply"` |  |
| `transparency_isolate` | Isolate blending: the blend modes inside this group blend with the group only, not with what lies under it |  |  |  |

## File

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `tool_clear` | New Image | `n` |  |  |
| `tool_save` | Save SVG | `s` |  |  |

## Group

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `group_align_box` | Use as Alignment Box |  |  |  |
| `group_align_box_clear` | Clear Alignment Box |  |  |  |
| `object_exit_isolation` | Exit Isolation |  |  |  |
| `object_group_columns` | Group by Column |  |  |  |
| `object_group_overlapping` | Group Overlapping Objects |  |  |  |
| `object_group_rows` | Group by Row |  |  |  |
| `object_isolate` | Isolate Group |  |  |  |
| `tool_group_elements` | Group Elements | `g` |  |  |
| `tool_make_link` | Make |  |  |  |
| `tool_make_link_multi` | Make |  |  |  |
| `tool_ungroup` | Ungroup Elements |  |  |  |
| `tool_unlink_use` | Break link to reference element |  |  |  |

## Layers

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `layer_collect` | Collect in New Layer |  |  |  |
| `layer_color` | Layer Colour |  | `layers: string`<br>`color: string` |  |
| `layer_delete` | Delete Layer |  |  |  |
| `layer_down` | Move Layer Down |  |  |  |
| `layer_flatten` | Flatten Artwork |  | `layers: string` |  |
| `layer_hide_others` | Hide Other Layers |  | `layers: string` |  |
| `layer_locate` | Locate Object in Layers |  |  |  |
| `layer_lock_others` | Lock Other Layers |  | `layers: string` |  |
| `layer_merge_selected` | Merge Selected Layers |  | `layers: string`<br>`into: string` |  |
| `layer_moreopts` | More options |  |  |  |
| `layer_new` | New Layer |  |  |  |
| `layer_outline` | Toggle Outline View |  | `layers: string`<br>`outline: boolean` |  |
| `layer_release_to_layers` | Release to Layers |  | `layers: string`<br>`build: boolean` |  |
| `layer_rename` | Rename Layer |  |  |  |
| `layer_reverse` | Reverse Layer Order |  | `layers: string` |  |
| `layer_show_all` | Show All Layers |  |  |  |
| `layer_template` | Toggle Tracing Template Layer |  |  |  |
| `layer_unlock_all` | Unlock All Layers |  |  |  |
| `layer_up` | Move Layer Up |  |  |  |

## Mask

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `clipmask_disable` | Disable Clip/Mask: show the object without its clip or mask, for a before/after; Shift-click the mask thumbnail |  |  |  |
| `clipmask_edit` | Edit Mask: draw, select and change the mask’s own shapes in place |  |  |  |
| `clipmask_invert` | Invert Mask: hide where the mask shows and show where it hides |  |  |  |
| `clipmask_luminance` | Luminance: the mask shows by its brightness |  |  |  |
| `clipmask_make` | Make Mask: give this object an empty mask and draw the shapes that reveal it |  |  |  |
| `clipmask_release` | Release Clip/Mask: drop the clip/mask from the selected shape |  |  |  |
| `clipmask_view` | View Mask: show only the mask on the canvas |  |  |  |
| `draw_inside` | Draw Inside: new art lands inside this shape, clipped to it, under its outline | `shift+d` |  |  |
| `tool_clip_set` | Set Clip: trim the top shape to the bottom shape’s silhouette |  |  |  |
| `tool_mask_set` | Set Mask: mask the top shape with the bottom shape’s silhouette |  |  |  |

## Move

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `move_down` | Nudge down (1px) | `arrowdown` |  |  |
| `move_down_big` | Nudge down (10px) | `shift+arrowdown` |  |  |
| `move_left` | Nudge left (1px) | `arrowleft` |  |  |
| `move_left_big` | Nudge left (10px) | `shift+arrowleft` |  |  |
| `move_right` | Nudge right (1px) | `arrowright` |  |  |
| `move_right_big` | Nudge right (10px) | `shift+arrowright` |  |  |
| `move_up` | Nudge up (1px) | `arrowup` |  |  |
| `move_up_big` | Nudge up (10px) | `shift+arrowup` |  |  |

## Navigate

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `cycle_next` | Cycle to next element | `shift+p` `tab` |  |  |
| `cycle_prev` | Cycle to previous element | `shift+o` `shift+tab` |  |  |

## Object

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `persp_attach` | Put on perspective plane |  |  |  |
| `persp_release` | Release from perspective |  |  |  |

## Path

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `path_add_anchors` | Add Anchor Points |  |  |  |
| `path_average_both` | Average Nodes: Both |  |  |  |
| `path_average_h` | Average Nodes: Horizontal |  |  |  |
| `path_average_v` | Average Nodes: Vertical |  |  |  |
| `path_edit_nodes` | Edit Points |  |  |  |
| `path_join` | Join Paths |  |  |  |
| `tool_add_subpath` | Add sub-path |  |  |  |
| `tool_node_clone` | Clone Node |  |  |  |
| `tool_node_corner` | Corner Node |  |  |  |
| `tool_node_delete` | Delete Node |  |  |  |
| `tool_node_link` | Link Control Points |  |  |  |
| `tool_node_smooth` | Smooth Node |  |  |  |
| `tool_openclose_path` | Open/close sub-path |  |  |  |
| `tool_stroke_to_path` | Stroke to Path |  |  |  |
| `tool_topath` | Convert to Path |  |  |  |

## Rotate

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `rotate_ccw` | Rotate −5° | `shift+ctrl+arrowleft` |  |  |
| `rotate_ccw_fine` | Rotate −0.1° | `ctrl+arrowleft` |  |  |
| `rotate_cw` | Rotate +5° | `shift+ctrl+arrowright` |  |  |
| `rotate_cw_fine` | Rotate +0.1° | `ctrl+arrowright` |  |  |

## Select

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `select_behind` | Select object behind |  |  |  |
| `select_inverse` | Select inverse |  |  |  |
| `select_next_above` | Select next object above |  |  |  |
| `select_next_below` | Select next object below |  |  |  |
| `select_object_groups` | Select all groups |  |  |  |
| `select_object_images` | Select all images |  |  |  |
| `select_object_masked` | Select all clipped and masked objects |  |  |  |
| `select_object_open_paths` | Select all open paths |  |  |  |
| `select_object_strays` | Select stray points and empty objects |  |  |  |
| `select_object_text` | Select all text |  |  |  |
| `select_same_blendmode` | Select same blend mode |  |  |  |
| `select_same_fill` | Select same fill |  |  |  |
| `select_same_fillstroke` | Select same fill & stroke |  |  |  |
| `select_same_opacity` | Select same opacity |  |  |  |
| `select_same_stroke` | Select same stroke |  |  |  |
| `select_same_strokeweight` | Select same stroke weight |  |  |  |
| `select_same_type` | Select same type |  |  |  |

## Selection

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `escape` | Cancel / deselect | `escape` |  |  |
| `select_all` | Select all | `meta+a` |  |  |

## Style

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `gradient_distribute` | Space gradient stops evenly |  |  |  |
| `gradient_reverse` | Reverse gradient stops |  |  |  |
| `palette_export` | Export palette |  | `format: "gpl" \| "hex" \| "json" = "gpl"`<br>`source: "palette" \| "drawing" = "palette"` | dialog |
| `palette_import` | Import palette |  |  | dialog |
| `palette_import_text` | Set palette from text |  | `text!: string`<br>`name: string` | hidden |

## Text

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `tool_bold` | Bold Text | `b` |  |  |
| `tool_char_style_clear` | Clear character overrides |  |  |  |
| `tool_char_style_new` | New character style from selection |  |  |  |
| `tool_char_style_update` | Redefine the character style from selection |  |  |  |
| `tool_italic` | Italic Text | `i` |  |  |
| `tool_para_style_clear` | Clear paragraph overrides |  |  |  |
| `tool_para_style_new` | New paragraph style from selection |  |  |  |
| `tool_para_style_update` | Redefine the paragraph style from selection |  |  |  |
| `tool_text_allcaps` | All caps |  |  |  |
| `tool_text_area` | Area text |  |  |  |
| `tool_text_autosize` | Let the box grow with its text |  |  |  |
| `tool_text_decoration_linethrough` | Line-Through |  |  |  |
| `tool_text_decoration_overline` | Overline |  |  |  |
| `tool_text_decoration_underline` | Underline |  |  |  |
| `tool_text_fit_box` | Fit the box to its text |  |  |  |
| `tool_text_outlines` | Create outlines |  |  |  |
| `tool_text_smallcaps` | Small caps |  |  |  |
| `tool_text_stroke_behind` | Stroke behind the fill |  |  |  |
| `tool_text_subscript` | Subscript |  |  |  |
| `tool_text_superscript` | Superscript |  |  |  |

## Tools

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `align_bottom_btn` | Align Bottom |  |  |  |
| `align_center_btn` | Align Center |  |  |  |
| `align_left_btn` | Align Left |  |  |  |
| `align_middle_btn` | Align Middle |  |  |  |
| `align_right_btn` | Align Right |  |  |  |
| `align_top_btn` | Align Top |  |  |  |
| `arrange_lower` | Send Backward |  |  |  |
| `arrange_raise` | Bring Forward |  |  |  |
| `arrange_switch` | Switch Layers |  |  |  |
| `arrange_to_back` | Send to Back |  |  |  |
| `arrange_to_front` | Bring to Front |  |  |  |
| `blend_align_path` | Align to path |  |  |  |
| `blend_detach_spine` | Detach spine |  |  |  |
| `blend_expand` | Expand blend |  |  |  |
| `blend_make` | Make blend |  |  |  |
| `blend_release` | Release blend |  |  |  |
| `blend_replace_spine` | Replace spine |  |  |  |
| `blend_reverse_spine` | Reverse spine |  |  |  |
| `brush_delete` | Delete brush |  |  |  |
| `brush_edit_path` | Edit path |  |  |  |
| `brush_expand` | Expand brush |  |  |  |
| `brush_new_art` | New art brush |  |  |  |
| `brush_new_pattern` | New pattern brush |  |  |  |
| `brush_redefine` | Redefine |  |  |  |
| `brush_release` | Release brush |  |  |  |
| `brush_stroke_apply` | Brush: apply the current brush to the selected strokes |  |  |  |
| `brush_stroke_release` | Brush: release the selected strokes into plain strokes |  |  |  |
| `brush_tile_clear` | Clear tile |  |  |  |
| `brush_tile_set` | Set tile |  |  |  |
| `brush_update` | Update strokes |  |  |  |
| `corner_kind_c` | Chamfered corners |  |  |  |
| `corner_kind_i` | Inverted round corners |  |  |  |
| `corner_kind_r` | Round corners |  |  |  |
| `distribute_h_btn` | Distribute Horizontally |  |  |  |
| `distribute_space_h_btn` | Distribute Horizontal Spacing |  |  |  |
| `distribute_space_v_btn` | Distribute Vertical Spacing |  |  |  |
| `distribute_v_btn` | Distribute Vertically |  |  |  |
| `ext-panning` | Panning [Space / mouse wheel + drag] |  |  |  |
| `glow_remove` | Remove glow, feather and grayscale |  |  |  |
| `grayscale_toggle` | Grayscale: turn the selected objects fully grey |  |  |  |
| `mobile_edit_toggle` | Mobile: switch between viewing and editing |  |  |  |
| `outline_remove` | Remove outline |  |  |  |
| `tool_arc` | Arc Tool |  |  |  |
| `tool_blend` | Blend tool: click one shape, then another, to blend them. More clicks add more keys |  |  |  |
| `tool_blobbrush` | Blob Brush | `shift+b` |  |  |
| `tool_brush` | Brush | `w` |  |  |
| `tool_command_search` | Command search | `meta+k` |  | dialog |
| `tool_corners` | Corners tool: drag the widget inside a corner to round it |  |  |  |
| `tool_curvature` | Curvature | `y` |  |  |
| `tool_cutter` | Cutter | `c` |  |  |
| `tool_dash_fit` | Fit dashes to the stroke |  |  |  |
| `tool_distort` | Distort tool: drag a corner of the selected shape or group |  |  |  |
| `tool_editor_prefs` | Editor Preferences |  |  | dialog |
| `tool_ellipse` | Ellipse | `e` |  |  |
| `tool_export` | Export |  |  | dialog |
| `tool_eyedropper` | Eye Dropper Tool | `meta+i` |  |  |
| `tool_favorites` | Favorites |  |  | dialog |
| `tool_fhpath` | Pencil Tool | `q` |  |  |
| `tool_gradient` | Gradient tool: edit the gradient of the selected shape |  |  |  |
| `tool_hints_view` | Tool hints |  |  |  |
| `tool_hotkeys` | Keyboard shortcuts |  |  | dialog |
| `tool_image` | Image Tool | `m` |  | dialog |
| `tool_image_crop` | Crop Image |  |  | dialog |
| `tool_image_crop_apply` | Apply Crop |  |  |  |
| `tool_image_crop_cancel` | Cancel Crop |  |  |  |
| `tool_import` | Import SVG |  |  | dialog |
| `tool_join_paths` | Close path |  |  |  |
| `tool_join_paths_multi` | Join paths |  |  |  |
| `tool_lasso` | Lasso: drag across objects to select them |  |  |  |
| `tool_layerView` | Layer Focus |  |  |  |
| `tool_line` | Line Tool | `l` |  |  |
| `tool_match_strokes` | Match strokes |  |  |  |
| `tool_measure` | Measure tool: drag between two points to read distance, angle and offsets |  |  |  |
| `tool_mirror_copy` | Mirror-copy selection across the canvas axis |  |  |  |
| `tool_mirror_copy_multi` | Mirror-copy selection across the canvas axis |  |  |  |
| `tool_mobile_mode` | Mobile mode |  |  |  |
| `tool_node_add_anchors` | Add anchor points |  |  |  |
| `tool_open` | Open SVG |  |  | dialog |
| `tool_path` | Path Tool | `p` |  |  |
| `tool_perspective` | Perspective grid: drag the vanishing points and handles; drag an object on a plane to move it within it |  |  |  |
| `tool_polargrid` | Polar Grid Tool |  |  |  |
| `tool_polygon` | Polygon Tool |  |  |  |
| `tool_puppet_warp` | Puppet Warp | `x` |  | dialog |
| `tool_rect` | Rectangle Tool | `r` |  |  |
| `tool_rectgrid` | Rectangular Grid Tool |  |  |  |
| `tool_rotate3d` | 3D Rotate tool: drag to turn the selected shape or group in 3D |  |  |  |
| `tool_save_as` | Save as SVG |  |  |  |
| `tool_scissors` | Scissors |  |  |  |
| `tool_search` | Command search |  |  | hidden |
| `tool_select` | Select Tool | `v` |  |  |
| `tool_set_option` | Set tool option |  | `option!: string`<br>`value: string = "true"` | hidden |
| `tool_shape_builder` | Shape builder |  |  |  |
| `tool_shapelib` | Shape library |  |  | dialog |
| `tool_shaper` | Shaper | `shift+n` |  |  |
| `tool_smart_snap` | Smart snapping |  |  |  |
| `tool_smooth` | Smooth tool |  |  |  |
| `tool_spiral` | Spiral Tool |  |  |  |
| `tool_split_grid` | Split into grid: replace a shape with rows × columns of rectangles |  |  | dialog |
| `tool_star` | Star Tool |  |  |  |
| `tool_tablet_mode` | Tablet mode |  |  |  |
| `tool_text` | Text Tool | `t` |  |  |
| `tool_text_on_path` | Put text on path |  |  |  |
| `tool_text_path_flip` | Flip text to the other side of the path |  |  |  |
| `tool_text_path_release` | Detach text from path |  |  |  |
| `tool_trace_image` | Convert to editable SVG |  |  | dialog |
| `tool_wand` | Magic Wand: click a shape to select every shape that looks like it |  |  |  |
| `tool_width` | Width tool |  |  |  |
| `tools_shapes` | Shapes Tool |  |  |  |

## Transform

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `tool_flip_h` | Flip Horizontally |  |  |  |
| `tool_flip_v` | Flip Vertically |  |  |  |
| `tool_ratio_lock` | Keep proportions when changing width or height |  |  |  |
| `tool_transform_each` | Transform each: scale, move, rotate or reflect every selected object about its own point |  |  | dialog |

## View

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `action_bar_toggle` | Action bar: show or hide the actions under the selection |  |  |  |
| `guides_clear` | Clear all guides |  |  |  |
| `guides_toggle_lock` | Lock / unlock guides |  |  |  |
| `guides_toggle_show` | Show / hide guides | `meta+;` |  |  |
| `panel_align` | Align |  |  |  |
| `panel_appearance` | Appearance |  |  |  |
| `panel_arrange` | Arrange |  |  |  |
| `panel_combine` | Combine |  |  |  |
| `panel_effects` | Effects |  |  |  |
| `panel_history` | History |  |  |  |
| `panel_layers` | Layers |  |  |  |
| `panel_properties` | Properties |  |  |  |
| `panel_show` | Panels |  | `panel!: "properties" \| "appearance" \| "effects" \| "align" \| "arrange" \| "combine" \| "layers" \| "history"` | hidden |
| `persp_plane_ground` | Perspective: draw on the floor |  |  |  |
| `persp_plane_left` | Perspective: draw on the left |  |  |  |
| `persp_plane_none` | Perspective: draw flat |  |  |  |
| `persp_plane_right` | Perspective: draw on the right |  |  |  |
| `persp_remove` | Remove perspective grid |  |  |  |
| `persp_toggle` | Show / hide perspective grid |  |  |  |
| `tool_frame` | Frame | `u` |  |  |
| `tool_grayscale_view` | Grayscale drawing: show the whole drawing in greys, saved with it |  |  |  |
| `tool_wireframe` | Wireframe Mode | `f` |  |  |
| `view_color_vision` | Colour vision preview |  | `mode: "off" \| "protanopia" \| "deuteranopia" \| "tritanopia" \| "achromatopsia"` |  |
| `view_curvature_comb` | Curvature comb |  |  |  |
| `view_tool_hints` | Tool hints |  |  |  |
| `view_tray_toggle` | Open / close the View menu |  |  |  |
| `zoom_fit` | Fit to canvas |  |  |  |

## Zoom

| Id | Label | Keys | Params | |
|---|---|---|---|---|
| `zoom_in` | Zoom in | `meta+arrowup` |  |  |
| `zoom_out` | Zoom out | `meta+arrowdown` |  |  |
