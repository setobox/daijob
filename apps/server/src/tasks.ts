import { randomUUID } from "node:crypto";
import { Store, taskSchema, now, DomainError, type Task } from "@daijob/core";
export class Tasks {
  private running = new Map<string, { controller: AbortController; done: Promise<void> }>();
  constructor(readonly store: Store) {
    for (const task of this.list())
      if (task.status === "running")
        this.store.put("task", task.id, {
          ...task,
          status: "error",
          message: "服务已重启，请重试。",
          updatedAt: now(),
        });
  }
  get(id: string) {
    return this.store.get("task", id, taskSchema);
  }
  list() {
    return this.store.list("task", taskSchema);
  }
  start(
    kind: string,
    run: (
      signal: AbortSignal,
      progress: (value: number, message: string) => void,
    ) => Promise<string>,
  ) {
    const task: Task = {
      id: randomUUID(),
      kind,
      status: "running",
      progress: 0,
      message: "准备中",
      createdAt: now(),
      updatedAt: now(),
    };
    this.store.put("task", task.id, task);
    const controller = new AbortController();
    const update = (data: Partial<Task>) =>
      this.store.put("task", task.id, { ...this.get(task.id), ...data, updatedAt: now() });
    const done = Promise.resolve()
      .then(() => run(controller.signal, (progress, message) => update({ progress, message })))
      .then((resultId) =>
        update({ status: "completed", progress: 100, message: "已完成", resultId }),
      )
      .catch((error: unknown) =>
        update({
          status: controller.signal.aborted ? "cancelled" : "error",
          message: controller.signal.aborted
            ? "已取消"
            : error instanceof DomainError
              ? error.message
              : "操作失败，请重试。",
        }),
      )
      .finally(() => {
        this.running.delete(task.id);
      });
    this.running.set(task.id, { controller, done });
    return task;
  }
  cancel(id: string) {
    this.get(id);
    this.running.get(id)?.controller.abort();
    return this.get(id);
  }
  async close() {
    for (const r of this.running.values()) r.controller.abort();
    await Promise.all([...this.running.values()].map((r) => r.done));
  }
}
