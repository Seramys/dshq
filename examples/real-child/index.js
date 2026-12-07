export const name = 'dshq-real-child'
export const inject = ['tools']

const childEvent = 'dshq/' + 'child-ping'

const Child = (ctx) => {
  ctx.on(childEvent, () => {})
}

export function apply(ctx) {
  ctx.effect(() => () => {})

  ctx.on('dshq/parent-ping', () => {
    ctx.plugin(Child)
  })
}
