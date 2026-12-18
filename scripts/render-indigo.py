"""Render the solver's geometry cache. Run with Blender 5.1 in background mode."""
import bpy
import json
import math
import numpy as np
from pathlib import Path
from mathutils import Vector
import sys

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
directory = Path(__file__).resolve().parents[1] / '.cache' / 'indigo'
data = json.loads((directory / 'topology.json').read_text())
scene.render.engine = 'BLENDER_WORKBENCH'
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.017, .017, .02)
sh = scene.display.shading
sh.light = 'STUDIO'
sh.studio_light = 'paint.sl'
sh.color_type = 'OBJECT'
sh.show_specular_highlight = False
sh.show_cavity = True
sh.cavity_type = 'WORLD'
sh.curvature_ridge_factor = .3
sh.cavity_valley_factor = 1.3
sh.cavity_ridge_factor = .25
sh.show_shadows = False
scene.display.render_aa = '8'
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x = 800
scene.render.resolution_y = 880
scene.render.resolution_percentage = 100
scene.render.fps = 30
scene.frame_start = 1
scene.frame_end = 180
bpy.ops.object.camera_add()
cam = scene.camera = bpy.context.object
cam.data.lens = 65
cam.data.clip_start = .05
bpy.ops.mesh.primitive_cylinder_add(vertices=120, radius=.57, depth=.03, location=(0,0,-.016))
bpy.context.object.color = (.013,.013,.016,1)
models = []
for name, color, n, faces in zip(['Form','Knit','Trousers'],[(.8,.81,.83),(.048,.09,.275),(.012,.012,.015)],data['counts'],data['faces']):
    m = bpy.data.meshes.new(name)
    m.from_pydata([(0.,0.,0.)]*n,[],np.array(faces).reshape(-1,3).tolist())
    m.polygons.foreach_set('use_smooth', np.ones(len(m.polygons),dtype=bool))
    obj=bpy.data.objects.new(name,m)
    obj.color=(*color,1)
    scene.collection.objects.link(obj)
    models.append(m)

def update(scene, *_):
    idx=scene.frame_current-1
    xyz=np.fromfile(directory/f'{idx}.bin',dtype='<f4').reshape((-1,3))
    xyz=xyz[:,[0,2,1]].copy()
    xyz[:,1]*=-1
    start=0
    for m,n in zip(models,data['counts']):
        m.vertices.foreach_set('co',xyz[start:start+n].reshape(-1))
        m.update()
        start+=n
    assert start==len(xyz)
    angle=-.15+1.08*math.sin(math.pi*max(0,min(1,(idx-12)/154)))**2
    cam.location=(3.59*math.sin(angle),-3.59*math.cos(angle),1.23)
    cam.rotation_euler=(Vector((0,0,.85))-cam.location).to_track_quat('-Z','Y').to_euler()

bpy.app.handlers.frame_change_pre.append(update)
if '--still' in sys.argv:
    scene.frame_set(1)
    scene.render.filepath=str(directory/'still.png')
    bpy.ops.render.render(write_still=True)
else:
    scene.render.image_settings.media_type='VIDEO'
    scene.render.ffmpeg.format='MPEG4'
    scene.render.ffmpeg.codec='H264'
    scene.render.ffmpeg.constant_rate_factor='HIGH'
    scene.render.filepath=str(directory.parents[1]/'public'/'indigo-motion.mp4')
    bpy.ops.render.render(animation=True)
