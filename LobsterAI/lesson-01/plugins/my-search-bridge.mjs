export const name = 'my-search-bridge';

export const inject = ['web'];

export function apply(ctx) {
  // 取得已有的 Web 服务
  const webService = ctx.web;

  // 在这里实现扩展、事件订阅或服务适配
  console.log('Search bridge loaded:', webService);
}

