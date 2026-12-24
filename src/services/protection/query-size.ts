import { GraphQLError } from "graphql/error";
import { ASTNode, ASTVisitor, Kind, SelectionSetNode } from "graphql/language";
import { ValidationContext } from "graphql/validation";

/** The largest query of the app has about 150. Reading many takes long by itself */
export const MAX_TOKENS = 1000;
/** The largest query of the app has about 40 fields */
const MAX_FIELDS = 200;
/** Each one can be a request to another service */
const MAX_OPERATIONS = 5;

/**
 * Refuses a query that asks for too much at once, such as the same login a thousand
 * times with different names, which would count as a single request.
 */
export function limitQuerySize(context: ValidationContext): ASTVisitor {
  const count = (node: SelectionSetNode, parents: string[]): number =>
    node.selections.reduce((total, selection) => {
      if (total > MAX_FIELDS) return total;
      if (selection.kind === Kind.FIELD) {
        const { selectionSet } = selection;
        return total + 1 + (selectionSet ? count(selectionSet, parents) : 0);
      }
      if (selection.kind === Kind.INLINE_FRAGMENT) {
        return total + count(selection.selectionSet, parents);
      }
      const name = selection.name.value;
      const fragment = context.getFragment(name);
      // Fragments that contain themselves are refused by another rule
      if (!fragment || parents.includes(name)) return total;
      return total + 1 + count(fragment.selectionSet, [...parents, name]);
    }, 0);

  const refuse = (message: string, node: ASTNode) =>
    context.reportError(new GraphQLError(message, { nodes: node }));

  return {
    OperationDefinition(node) {
      if (count(node.selectionSet, []) > MAX_FIELDS) {
        refuse(`Ask for at most ${MAX_FIELDS} fields at once.`, node);
      }
      if (topLevelFields(context, node.selectionSet, []) > MAX_OPERATIONS) {
        refuse(`Do at most ${MAX_OPERATIONS} things at once.`, node);
      }
    },
  };
}

function topLevelFields(
  context: ValidationContext,
  node: SelectionSetNode,
  parents: string[]
): number {
  return node.selections.reduce((total, selection) => {
    if (total > MAX_OPERATIONS || selection.kind === Kind.FIELD)
      return total + 1;
    if (selection.kind === Kind.INLINE_FRAGMENT) {
      return total + topLevelFields(context, selection.selectionSet, parents);
    }
    const name = selection.name.value;
    const fragment = context.getFragment(name);
    if (!fragment || parents.includes(name)) return total;
    return (
      total + topLevelFields(context, fragment.selectionSet, [...parents, name])
    );
  }, 0);
}
