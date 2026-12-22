import bpy, math, os
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath('agentrig-robot.glb'))
sc=bpy.context.scene
print('OBJECTS',[(o.name,o.type) for o in bpy.data.objects],flush=True)
print('ACTIONS',[(a.name,tuple(a.frame_range)) for a in bpy.data.actions],flush=True)
for o in sc.objects:
 if o.animation_data:
  print('ANI',o.name,[(t.name,[(s.name,s.action.name if s.action else '',s.frame_start,s.frame_end) for s in t.strips]) for t in o.animation_data.nla_tracks],flush=True)
arm=next(o for o in sc.objects if o.type=='ARMATURE')
for o in sc.objects:
 if o.animation_data:
  for track in o.animation_data.nla_tracks:track.mute=True
def pose(name):
 a=next((a for a in bpy.data.actions if a.name.lower()==(name+'_RobotArmature').lower()),None)
 if not a:
  a=next((a for a in bpy.data.actions if name.lower() in a.name.lower()),None)
 if a:arm.animation_data.action=a
 sc.frame_set(int(a.frame_range[0]) if a else 1)
 bpy.context.view_layer.update()
 return a
a=pose('Idle')
points=[]
for o in sc.objects:
 if o.type=='MESH':
  ev=o.evaluated_get(bpy.context.evaluated_depsgraph_get())
  points.extend([ev.matrix_world@Vector(v) for v in ev.bound_box])
lo=Vector(tuple(min(v[i] for v in points) for i in range(3)));hi=Vector(tuple(max(v[i] for v in points) for i in range(3)))
print('BBOX',lo,hi,flush=True);center=(lo+hi)/2;h=max(hi.z-lo.z,.1)
bpy.ops.object.camera_add(location=center+Vector((.35,-4,1.0))*h);cam=bpy.context.object
cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=h*1.38;sc.camera=cam
sc.render.engine='BLENDER_WORKBENCH';sc.display.shading.light='STUDIO';sc.display.shading.studiolight_rotate_z=.4;sc.view_settings.view_transform='Standard';sc.display.shading.color_type='MATERIAL';sc.display.shading.show_shadows=True;sc.display.shading.show_cavity=True;sc.display.shading.cavity_type='BOTH';sc.display.shading.show_specular_highlight=True

# Render the upstream rig's actual animations; no new geometry.
import tempfile
sc.render.film_transparent=True
sc.render.resolution_x=sc.render.resolution_y=224
sc.render.resolution_percentage=100
sc.render.image_settings.file_format='PNG'
sc.render.image_settings.color_mode='RGBA'
target=os.environ.get('LION_AVATAR_TEMP','/tmp/lionrobot/frames')
os.makedirs(target,exist_ok=True)
for state,action,count in [('idle','Idle',1),('working','Yes',10),('done','ThumbsUp',8),('unavailable','No',8)]:
 a=pose(action)
 for i in range(count):
  sc.frame_set(round(a.frame_range[0]+(a.frame_range[1]-a.frame_range[0])*i/count))
  sc.render.filepath=os.path.join(target,f'{state}-{i:02d}.png')
  bpy.ops.render.render(write_still=True)
