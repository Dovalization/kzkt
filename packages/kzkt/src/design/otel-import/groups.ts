/** Puts `item` in the group of `key`, in the list that is there: a copy for each item takes the square of the time. */
export const addToGroup = <Item>(groups: Map<string, Item[]>, key: string, item: Item): void => {
  const group = groups.get(key);
  if (group === undefined) groups.set(key, [item]);
  else group.push(item);
};
