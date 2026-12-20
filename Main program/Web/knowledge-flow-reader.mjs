// Read from the active library on each call. The conservative row guard
// precedes scope allocation and never returns private counts or field names.
import {validate} from './catalog.mjs';
import {knowledgeFlow} from './knowledge-flow.mjs';

const limits=Object.freeze({nodes:12000,assertions:60000});

export function readKnowledgeFlow(args,{one,readKnowledgeFlowSnapshot,scope,context,contactWeight}) {
    validate('knowledgeFlow',args);
    const evaluate=context(args.given??[]);
    const size=one('SELECT (SELECT count(*) FROM kg_nodes) nodes, (SELECT count(*) FROM kg_assertions) assertions');
    if (size.nodes>limits.nodes||size.assertions>limits.assertions)
        return {view:args.view??'overview',limited:true,reason:'inputLimit',items:[],truncated:false,nextOffset:null,limits};
    return knowledgeFlow(readKnowledgeFlowSnapshot(scope()),args,{context:()=>evaluate,contactWeight});
}
