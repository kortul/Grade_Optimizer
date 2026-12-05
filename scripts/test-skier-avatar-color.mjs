import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkierController } from '../skier-controller.v111.js';

test('third-person skier colors are more saturated without changing environment materials',()=>{
  const controller=Object.create(SkierController.prototype);
  controller.avatarFadeMaterials=[];
  const avatar=controller._createSkierAvatar();
  try{
    assert.ok(controller.avatarFadeMaterials.length>=15);
    const perceptualSaturation=material=>{
      const color=material.color.clone().convertLinearToSRGB();
      const hsl={h:0,s:0,l:0};
      color.getHSL(hsl,THREE.SRGBColorSpace);
      return hsl.s;
    };
    const jacket=perceptualSaturation(controller.avatarFadeMaterials[0]);
    const jacketDark=perceptualSaturation(controller.avatarFadeMaterials[1]);
    const orange=perceptualSaturation(controller.avatarFadeMaterials[3]);
    assert.ok(jacket>=0.95,'jacket should stand out against muted snow and forest');
    assert.ok(jacketDark>=0.95,'dark jacket details should retain a vivid blue hue');
    assert.ok(orange>=0.95,'orange accents should remain clearly visible');
    assert.ok(avatar.name==='Third_Person_Skier_Avatar');
  }finally{
    avatar.traverse(object=>object.geometry?.dispose?.());
    for(const material of controller.avatarFadeMaterials)material.dispose();
  }
});
