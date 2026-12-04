export function createClock(now = () => new Date()) {
  if (typeof now !== 'function') throw new TypeError('Clock now must be a function');
  return Object.freeze({
    now() {
      const value = new Date(now());
      if (Number.isNaN(value.getTime())) throw new TypeError('Clock returned an invalid date');
      return value;
    },
  });
}

export const systemClock = createClock();
