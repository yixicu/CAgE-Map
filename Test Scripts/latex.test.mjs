import test from 'node:test';
import assert from 'node:assert/strict';
import {suggest,missingBrackets,bracketEdit} from '../Main program/Web/client/latex.mjs';

const top=(source,at=source.length)=>suggest(source,at)?.items[0]?.code;
test('commands and names match without damaging their boundaries',()=>{
    assert(suggest('\\',1).items.length>100);
    assert.equal(top('\\fr'),'\\frac{}{}');
    assert.equal(top('$fr'),'\\frac{}{}');
    assert.equal(top('frac'),'\\frac{}{}');
    assert.equal(top('rho'),'\\rho');
    assert.equal(top('$x=rho'),'\\rho');
    assert.equal(top('x = rho'),'\\rho');
    assert.equal(top('\\frac{rho'),'\\rho');
    assert.equal(top('$\\fr',4),'\\frac{}{}');
    assert.equal(top('D:\\rho'),undefined);
    assert.equal(top('D:\\test\\rho'),undefined);
    assert.equal(top('Read this.\n\n$rh'),'\\rho');
    assert.equal(top('$\\rho'),'\\rho');
    assert.equal(top('$$\n\\Gamm'),'\\Gamma');
    assert.equal(top('\\(alpha'),'\\alpha');
    assert.equal(top('\\[\\sqrt'),'\\sqrt{}');
    assert.equal(top('$\\fr{a}{b}$',4),'\\frac');
    assert.equal(top('The sum'),undefined);
    assert.equal(top('fraction'),undefined);
    assert.equal(top('rho value',2),undefined);
    assert.equal(top('$$\n\\\\'),undefined);
    assert.equal(top('`$\\rho'),undefined);
    assert.equal(top('```tex\n\n\\rho'),undefined);
    assert.equal(top('~~~tex\n\\rho'),undefined);
    assert.equal(top('[[\\rho'),undefined);
    assert.equal(top('$\\text{rho'),undefined);
    assert.equal(top('The price is \\$5, then fr'),undefined);
    assert.equal(top('```js\nconst n=4\n```\n$rh'),'\\rho');
    assert.equal(top('$a$ in'),undefined);
    assert.equal(top('$$\n\\unknownxyz'),undefined);
});
test('close only unmatched, unambiguous math brackets',()=>{
    for(const [source,missing] of [
        ['$f([x^{2', '}])'],['$a+(b',')'],['\\[\\left( x','\\right)'],
        ['$$\n\\frac{a}{\\sqrt{b','}}'],['\\(\\left\\{x','\\right\\}'],
        ['$\\{ x \\}',''],['$\\left(x\\right)',''],['$[0,1)',''],['$a+(b]',''],
        ['text (',''],['`$f(',''],['~~~\n$f(',''],['$a+(b,',''],['$\\text{a (b}','']
    ]) assert.equal(missingBrackets(source,source.length),missing,source);
    assert.equal(missingBrackets('$a+(b)$',5),'');
    assert.equal(missingBrackets('$$\n(a\n+b)\n$$',5),'');
    assert.equal(missingBrackets('$$\n(a\n$$',5),')');
    assert.equal(missingBrackets('$x^{2$',5),'}');
});
test('newlines keep closing math delimiters and avoid duplicate groups',()=>{
    for(const [text,at,expected] of [
        ['$f(x$',4,'$f(x)$\n'],['$f(x$',5,'$f(x)$\n'],
        ['\\[x^{2\\]',6,'\\[x^{2}\\]\n'],
        ['$$\n(x\n$$',5,'$$\n(x)\n$$\n'],['$$\n(x\n$$',8,'$$\n(x)\n$$\n'],
        ['\\frac{1}{b',10,'\\frac{1}{b}\n']
    ]){
        const edit=bracketEdit(text,at);
        assert(edit,text);
        assert.equal(text.slice(0,edit.start)+edit.value+text.slice(edit.end),expected);
    }
    assert.equal(bracketEdit('$f(x)$',6),undefined);
    assert.equal(bracketEdit('Not a formula $',15),undefined);
});
