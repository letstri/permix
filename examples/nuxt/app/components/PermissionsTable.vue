<script setup lang="ts">
import { posts } from '#shared/users'

const { check, isReady, error } = usePermix()
const flags = usePermix('flags')
</script>

<template>
  <p data-test="ready">ready: {{ isReady }}</p>
  <p v-if="error" data-test="error">
    Couldn't load permissions: {{ error.message }}
  </p>
  <ul>
    <li data-test="create">post.create: {{ check('post.create') }}</li>
    <li data-test="admin">admin.access: {{ check('admin.access') }}</li>
    <li data-test="beta">beta.enabled: {{ flags.check('beta.enabled') }}</li>
    <li v-for="post in posts" :key="post.id" :data-test="`update-${post.id}`">
      {{ post.title }}: update {{ check('post.update', post) }}
    </li>
  </ul>
  <PermixCheck path="post.delete" :data="posts[0]">
    <button data-test="delete">Delete</button>
    <template #otherwise
      ><span data-test="no-delete">Can't delete</span></template
    >
  </PermixCheck>
</template>
