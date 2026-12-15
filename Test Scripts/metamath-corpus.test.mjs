import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractProofDependencies, predictSupport, maskBridge} from './metamath-corpus.mjs';

test('compressed uses actual dictionary slots; scope controls mandatory hypotheses',()=>{
    const fixture='$c wff |- $. $v x y $. fx $f wff x $. fy $f wff y $. '+
      'axi $a |- x $. unused $a |- x $. ${ h $e |- x $. '+
      'one $p |- x $= ( axi unused ) ABCZ E $. $} '+
      'two $p |- x $= fx one $. three $p |- x $= ( two ) B $.';
    const graph=extractProofDependencies(fixture);
    assert.deepEqual(graph.theorems.get('one'),['axi']);
    assert.deepEqual(graph.theorems.get('two'),['one']);
    assert.deepEqual(graph.theorems.get('three'),['two']);
});

test('masked nodes and incident edges never reach the scorer',()=>{
    const graph={nodes:['A','B','V','M','D'],edges:[['A','B'],['B','V'],['A','M'],['M','V']]};
    const {visible,answer}=maskBridge(graph,'M');
    assert.deepEqual(answer,{incoming:['A'],outgoing:['V']});
    assert.deepEqual(visible.edges,[['A','B'],['B','V']]);
    assert(!visible.nodes.includes('M'));
    assert.equal(predictSupport(visible,'V').paths.get('A'),1);
    assert.equal(predictSupport(visible,'V').paths.has('M'),false);
});
